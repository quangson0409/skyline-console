# Runbook: Console mới (skyline-console-new) trên lab

> Viết cho: kỹ sư vận hành/phát triển cần dựng, cập nhật, kiểm tra hoặc gỡ bộ **console mới + audit-proxy + backup-scheduler** trên cụm lab `ngs-poc-openstack`.
>
> Trạng thái thực tế (2026-12-21):
> * **HA Phase A đã chạy**: console + audit-proxy active/active trên 3 controller, sau Kolla HAProxy, tại **`http://10.0.29.10:8090`**.
> * **HA Phase B đã chạy**: `backup-scheduler` chạy trên cả 3 controller theo kiểu leader/standby, state nằm trong MariaDB (`skyline_scheduler`), API nội bộ ở `http://10.0.29.10:8787`.
> * Stack cũ trên `http://10.0.29.5:8080` (console + audit-proxy) vẫn chạy làm đường lui. Scheduler cũ trên node này **đã dừng** và chỉ giữ lại để rollback.
> * Skyline của Kolla (`http://10.0.29.10:9999`) không bị thay thế và là giao diện dự phòng.
> * **Adjutant (2026-12-25)**: yêu cầu thêm quota và xin project mới, admin duyệt. Chạy trên 3 controller (host network, `10.0.29.1x:5050`), VIP `http://10.0.29.10:5050`. Xem [mục 11](#11-adjutant-yêu-cầu-tài-nguyên).
>
> Runbook vận hành của cụm: `runbook/28_RUNBOOK_TRIEN_KHAI_AUDIT_LOGS_VA_BACKUP_SCHEDULER.md` trong repo lab.

## Mục lục

1. [Kiến trúc](#1-kiến-trúc)
2. [Yêu cầu](#2-yêu-cầu)
3. [Triển khai lần đầu](#3-triển-khai-lần-đầu)
4. [Cập nhật](#4-cập-nhật)
5. [Kiểm tra sau triển khai](#5-kiểm-tra-sau-triển-khai)
6. [Bản đồ cấu hình](#6-bản-đồ-cấu-hình)
7. [Vận hành hằng ngày](#7-vận-hành-hằng-ngày)
8. [Rollback và gỡ bỏ](#8-rollback-và-gỡ-bỏ)
9. [Xử lý sự cố](#9-xử-lý-sự-cố)
10. [Giới hạn và việc còn lại](#10-giới-hạn-và-việc-còn-lại)
11. [Adjutant (yêu cầu tài nguyên)](#11-adjutant-yêu-cầu-tài-nguyên)

## 1. Kiến trúc

### 1.1. Các node

| Node | IP | Chạy gì |
| --- | --- | --- |
| `lab-controller-00` | `10.0.29.11` | `console` (`10.0.29.11:8091`), `audit-proxy`, `backup-scheduler` (`10.0.29.11:8787`, leader hoặc standby), cron retention |
| `lab-controller-01` | `10.0.29.12` | như trên |
| `lab-controller-02` | `10.0.29.13` | như trên |
| VIP (keepalived của Kolla) | `10.0.29.10` | HAProxy frontend `:8090` (console mới), `:8787` (scheduler leader, nội bộ), `:9999` (Skyline Kolla), `:3306` (ProxySQL)… |
| `lab-deployment-00` | `10.0.29.5` | Nơi build image; stack cũ `:8080` (console + audit-proxy, đường lui); container scheduler cũ đã dừng (profile `standalone`) |

Kiểm tra node nào đang giữ VIP: `ip -4 addr | grep 10.0.29.10`.

### 1.2. Luồng request

```text
Trình duyệt ─► VIP 10.0.29.10:8090  (Kolla HAProxy: skyline_console_v2_front, balance source, option forwardfor)
                 ├─► 10.0.29.11:8091 ┐
                 ├─► 10.0.29.12:8091 ├─ console (nginx + React) ─► audit-proxy:8788 (cùng node)
                 └─► 10.0.29.13:8091 ┘
audit-proxy ─┬─ /api/           ─► Skyline Kolla   http://10.0.29.10:9999
             ├─ /scheduler-api/ ─► VIP 10.0.29.10:8787 (skyline_scheduler_front) ─► backup-scheduler LEADER /api/v1
             ├─ /audit-api/     ─  API đọc log (xác thực token Keystone), log gói tin từ OpenSearch 10.0.29.10:9200
             └─ ghi sự kiện    ─► MariaDB Galera qua ProxySQL (VIP:3306), database skyline_audit
backup-scheduler (3 bản, 1 leader) ─ state + lease ─► MariaDB qua ProxySQL (VIP:3306), database skyline_scheduler
backup-scheduler ─ CINDER_URL=http://audit-proxy:8788/upstream/cinder/... ─► Cinder (qua audit-proxy cùng node)
backup-scheduler ─ AUDIT_URL=http://audit-proxy:8788 ─► báo kết quả từng lần chạy (audit-proxy cùng node)
```

### 1.3. Các quyết định thiết kế cần nhớ

* **Console publish `<IP node>:8091`, không publish `0.0.0.0`.** HAProxy trên node giữ VIP đã bind `10.0.29.10:8090`.
* **`balance source`:** một trình duyệt luôn vào cùng một audit-proxy. Rate limit của audit-proxy nằm trong RAM từng instance, nên vẫn đúng theo từng client.
* **IP thật của client:**
  * HAProxy xóa `X-Forwarded-For` do client gửi lên, rồi tự thêm địa chỉ thật của client.
  * nginx (`nginx.conf`) chỉ tin header này khi request đến từ `10.0.29.0/24` hoặc `172.16.0.0/12`.
  * Dải `172.16.0.0/12` cần có vì HAProxy gọi console trên chính node của nó đi qua docker-proxy, nên IP nguồn là gateway của docker bridge.
  * Client đi thẳng vào `<node>:8091` vẫn giữ IP thật (DNAT), nên không thể giả header.
* **Healthcheck `GET /audit-api/health` đi qua nginx tới audit-proxy:** một trong hai chết thì node bị loại khỏi pool sau khoảng 6 giây (`inter 2000 fall 3`).
* **Timeout 3600s** ở nginx và HAProxy: upload/download Swift qua console có thể kéo dài tới 1 giờ.
* **Tên service HAProxy là `skyline-console-v2.cfg` và `skyline_console_v2_front/back`.**
  * `skyline-console.cfg` và `skyline_console_front/back` là của Skyline Kolla (`:9999`), mà audit-proxy đang chuyển tiếp tới.
  * File trùng tên sẽ **ghi đè** cấu hình đó.
* **Cài cấu hình HAProxy bằng reload nóng (SIGUSR2), không dùng `kolla-ansible reconfigure -t loadbalancer`.** Lệnh reconfigure dừng rồi bật lại haproxy, proxysql và keepalived trên từng node, làm rớt VIP và mọi kết nối DB.
* **Image build trên Deployment Node** (node này có internet). Gắn tag `<version>-<git sha>` và chép sang controller bằng `docker save | docker load`. Lý do: registry `10.0.29.5:5000` đòi đăng nhập, mà controller không đăng nhập (Kolla truyền credential theo từng lần pull).
* **Một bộ secret cho cả cụm:** `/etc/skyline-console/*.env` trên 3 controller giống hệt `/etc/kolla/audit-proxy/*.env` trên Deployment Node.
* **backup-scheduler là active/passive, bầu leader bằng một dòng lease trong MariaDB** (`skyline_scheduler.leases`):
  * Mỗi 5 giây, từng bản thử lấy hoặc gia hạn lease trong một transaction có khóa dòng (`SELECT ... FOR UPDATE`). Lease hết hạn sau 15 giây.
  * Chỉ leader chạy lịch và phục vụ API. Standby trả `503` cho mọi API, nhưng `/api/v1/health` vẫn `200` để Docker coi là sống.
  * HAProxy kiểm tra `GET /api/v1/leader` (chỉ leader trả `200`), nên mọi request đi tới leader.
  * Không dùng `GET_LOCK`, vì Galera không đồng bộ lock này giữa các node.
* **Fencing:** mỗi lệnh ghi state là một transaction kiểm tra lại, dưới khóa dòng, rằng lease vẫn thuộc mình và chưa hết hạn. Một leader cũ bị treo rồi tỉnh lại không ghi đè được state của leader mới. Nó tự dừng runner và chuyển sang standby.
* **Leader tự nghỉ trước khi lease hết hạn trong DB** (sau `TTL − chu kỳ gia hạn` = 10 giây không gia hạn được). Nhờ vậy, không có lúc nào hai bản cùng chạy lịch.
* **Thời gian failover:** dừng có kiểm soát (`docker stop`, cập nhật) thì leader nhả lease ngay, VIP có leader mới sau khoảng 6 giây (2 lần check HAProxy). Node chết đột ngột thì khoảng 15–20 giây.
* **Không bao giờ chạy scheduler `STORE=file` song song với cụm controller:** mọi lịch sẽ chạy hai lần. Vì vậy container trên `10.0.29.5` nằm trong profile `standalone` và `redeploy.sh` chế độ lab từ chối build nó.

## 2. Yêu cầu

* **Máy dev:**
  * SSH bằng khóa tới `root@10.0.29.5` (BatchMode).
  * `tar`, `bash` (Git Bash trên Windows), `node` >= 24 để chạy test.
  * Không cần Docker.
* **Deployment Node `10.0.29.5`:**
  * Docker + Docker Compose v2, **có internet** (build image kéo `node:24-alpine`, `nginx:alpine` và chạy `npm ci`).
  * Thư mục `/opt/skyline-console-new`.
  * **Không có Node.js**, nên mọi thứ build bằng Docker.
  * SSH bằng khóa tới `root@10.0.29.11/12/13`.
* **Controller:** Docker 29.x + Compose v5 (đã có sẵn từ Kolla), rsyslog đang chạy, port `8091` trên IP node còn trống.
* **Quyền DB:**
  * Tạo database và user qua **VIP ProxySQL** bằng `root_shard_0`.
  * Mật khẩu là `database_password` trong `/etc/kolla/passwords.yml`. Script tự đọc và không in ra.
* **Không cần cửa sổ bảo trì:** user ProxySQL được thêm lúc đang chạy bằng `deploy/proxysql-user.sh` (bước 3.3). Chỉ cách cũ, restart cuốn chiếu `proxysql`, mới làm node giữ VIP gián đoạn DB vài giây.

Mọi bí mật đi qua file hoặc biến môi trường. **Không** viết mật khẩu vào lệnh, file compose hay tài liệu. Không có lệnh nào ở đây gửi bí mật qua máy dev.

## 3. Triển khai lần đầu

Các bước 3.1–3.4 chỉ làm **một lần cho cả cụm**. Nếu `/etc/kolla/audit-proxy/` trên `10.0.29.5` đã có `db.env`, `maint.env`, `scheduler.env` và `scheduler-db.env` thì bỏ qua và làm từ bước 3.5.

Cụm đang chạy Phase A (scheduler còn trên `10.0.29.5`, có `state.json`) thì **không** làm theo thứ tự 3.5 → 3.7 cho scheduler, mà làm theo [mục 3.9](#39-chuyển-backup-scheduler-sang-controller-phase-b) để chuyển state sang DB trước.

### 3.1. Đưa mã nguồn lên Deployment Node

```bash
# máy dev, từ gốc repo
tar --exclude=node_modules --exclude=data --exclude='*.sqlite' -cf - audit-proxy backup-scheduler \
  | ssh root@10.0.29.5 'mkdir -p /opt/skyline-console-new && tar -xf - -C /opt/skyline-console-new'
```

### 3.2. Tạo database, bảng và user

Chạy trên `10.0.29.5`:

```bash
cd /opt/skyline-console-new/audit-proxy
DRY_RUN=1 MARIADB_HOST=10.0.29.10 ./scripts/provision-db.sh   # chỉ xem SQL (mật khẩu bị che), không đổi gì
MARIADB_HOST=10.0.29.10 ./scripts/provision-db.sh              # thực hiện
```

Kết quả:
* Database `skyline_audit`, bảng `audit_events` phân vùng theo tháng.
* User `audit_app`: chỉ có `SELECT, INSERT` trên `audit_events`.
* User `audit_maint`: có `SELECT, INSERT, ALTER, DROP, CREATE, INDEX`, chỉ dùng cho job retention.
* Cả hai user được tạo cho host `10.0.29.%`, nên dùng được từ cả controller lẫn Deployment Node.
* Mật khẩu ghi vào `/etc/kolla/audit-proxy/` (`db.env`, `maint.env`, `proxysql-audit_*.yaml`), quyền `0600`.

Database của scheduler, cũng chạy trên `10.0.29.5`:

```bash
cd /opt/skyline-console-new/backup-scheduler
DRY_RUN=1 MARIADB_HOST=10.0.29.10 ./scripts/provision-db.sh   # chỉ xem SQL
MARIADB_HOST=10.0.29.10 ./scripts/provision-db.sh
```

* Database `skyline_scheduler`, gồm bảng `schedules`, `runs`, `leases` (`backup-scheduler/sql/schema.sql`). Dòng lease được tạo sẵn.
* User `scheduler_app`: chỉ có `SELECT, INSERT, UPDATE, DELETE` trên `skyline_scheduler.*`, host `10.0.29.%`.
* Mật khẩu ghi vào `/etc/kolla/audit-proxy/scheduler-db.env` và `proxysql-scheduler_app.yaml`, quyền `0600`. Chạy lại script thì giữ nguyên mật khẩu cũ.
* Lệnh `SHOW GRANTS` ở cuối in ra **hash** mật khẩu của user. Đừng dán output này vào ticket hay chat.

### 3.3. Khai báo user trong ProxySQL

ProxySQL đứng trước MariaDB và chỉ cho những user nó biết đăng nhập (bài học LL-KOLLA-3 / INC-17).

**Cách khuyên dùng: thêm lúc đang chạy, không restart.** Chạy trên máy dev, từ gốc repo, mỗi user một lần:

```bash
deploy/proxysql-user.sh /etc/kolla/audit-proxy/proxysql-audit_app.yaml
deploy/proxysql-user.sh /etc/kolla/audit-proxy/proxysql-audit_maint.yaml
deploy/proxysql-user.sh /etc/kolla/audit-proxy/proxysql-scheduler_app.yaml
```

Trên từng controller, script làm hai việc:
* Chép file vào `/etc/kolla/proxysql/users/<user>.yaml` (`0640`). proxysql chạy với `--initial`, nên mỗi lần khởi động nó dựng lại user từ các file này. User vẫn còn sau restart và sau Kolla reconfigure.
* Nạp user vào proxysql đang chạy qua admin socket (`LOAD MYSQL USERS TO RUNTIME`), bằng client trong image `mariadb-server`. Mật khẩu admin đọc từ `/etc/proxysql.cnf` trong container, đi qua `MYSQL_PWD`, không in ra.

Mỗi node phải in bảng có dòng `<user> | 0 | 1`. Mỗi user hiện hai dòng, một cho frontend và một cho backend, là bình thường.

**Cách cũ: restart cuốn chiếu.**

1. Chép file user lên **cả 3 controller**. Chạy từ `10.0.29.5`, thay `XX` bằng `00`, `01`, `02`:
   ```bash
   scp /etc/kolla/audit-proxy/proxysql-audit_app.yaml   lab-controller-XX:/etc/kolla/proxysql/users/audit_app.yaml
   scp /etc/kolla/audit-proxy/proxysql-audit_maint.yaml lab-controller-XX:/etc/kolla/proxysql/users/audit_maint.yaml
   ssh lab-controller-XX 'chmod 640 /etc/kolla/proxysql/users/audit_*.yaml'
   ```
2. Restart `proxysql` lần lượt từng node, **node giữ VIP làm cuối**. Chờ `healthy` rồi mới sang node kế:
   ```bash
   ssh lab-controller-01 'docker restart proxysql'
   ssh lab-controller-02 'docker restart proxysql'
   ssh lab-controller-00 'docker restart proxysql'   # giả sử -00 đang giữ VIP
   ```
3. Kiểm tra: lệnh `docker exec proxysql ls /etc/proxysql/users | grep audit` phải ra 2 file trên mỗi node.

Sau mỗi lần Kolla `reconfigure` hoặc `upgrade`, kiểm tra lại hai file này vẫn còn.

### 3.4. Sinh secret cho scheduler

Chạy trên `10.0.29.5`:

```bash
umask 077
printf 'SCHEDULER_SECRET=%s\nAUDIT_INTERNAL_SECRET=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" \
  > /etc/kolla/audit-proxy/scheduler.env
```

* `SCHEDULER_SECRET` mã hóa credential lưu trong scheduler. **Mất hoặc đổi secret này thì các lịch hiện có không giải mã được nữa**, nên phải sao lưu file.
* `AUDIT_INTERNAL_SECRET` dùng chung giữa scheduler và **mọi** audit-proxy.

### 3.5. Dựng stack đường lui trên Deployment Node

```bash
# máy dev, từ gốc repo
deploy/redeploy.sh
```

Lệnh này dựng `console` (`:8080`) và `audit-proxy` theo `deploy/docker-compose.lab.yml`. audit-proxy ở đây cũng gọi scheduler leader qua `http://10.0.29.10:8787` (`UPSTREAM_SCHEDULER`, có thể ghi đè trong `.env`).

`backup-scheduler` trong file này nằm trong profile `standalone`: `up -d` không bật nó, và `deploy/redeploy.sh backup-scheduler` ở chế độ lab bị từ chối. Chỉ dùng khi rollback ([mục 8.5](#85-đưa-backup-scheduler-về-deployment-node)).

### 3.6. Dựng console + audit-proxy + backup-scheduler trên 3 controller

```bash
# máy dev, từ gốc repo
TARGET=controllers deploy/redeploy.sh
```

Script làm các bước sau, cuốn chiếu `10.0.29.11` → `.12` → `.13`:

1. Chạy test cục bộ, build thử console, kiểm tra `nginx.conf` không có BOM.
2. Upload mã nguồn lên `10.0.29.5`, build image tag `<version>-<git sha>`. Nếu working tree chưa commit thì tag có thêm `-dirty<thời gian>`.
3. Với từng node:
   1. Chép `docker-compose.controller.yml` và `audit-maint.sh` vào `/opt/skyline-console-new/`.
   2. Nếu node chưa có `/etc/skyline-console/{db,scheduler,maint}.env` hoặc `scheduler-db.env`: chép thẳng từ `/etc/kolla/audit-proxy/` trên Deployment Node sang (`0700`/`0600`). Thiếu `scheduler-db.env` ở bản gốc thì dừng và nhắc chạy `provision-db.sh`.
   3. Nếu node chưa có image: `docker save | docker load`.
   4. Ghi `/opt/skyline-console-new/.env` gồm `NODE_IP`, `CONSOLE_IMAGE`, `AUDIT_PROXY_IMAGE`, `SCHEDULER_IMAGE`.
   5. Chạy `docker compose -f docker-compose.controller.yml up -d --pull never`.
   6. Chờ `http://<node>:8091/audit-api/health` trả 200, tối đa 90 giây. **Không đạt thì dừng cả rollout**, các node phía sau giữ nguyên bản cũ.
   7. Chờ `http://<node>:8787/api/v1/health` trả 200, rồi in vai trò của scheduler (`leader` / `standby`). Không lên thì in 20 dòng log cuối và dừng.
   8. Ghi cron `/etc/cron.d/skyline-audit-maint` với nội dung `17 3 * * * root /opt/skyline-console-new/audit-maint.sh`.

Mỗi node phải in ra `health 10.0.29.1x: 200` và `scheduler 10.0.29.1x: leader|standby`, với đúng một `leader` trong cả cụm. Ở bước cuối "through the VIP", kết quả `000` hoặc "not reachable" là bình thường khi chưa làm bước 3.7.

### 3.7. Cài service HAProxy trên VIP

```bash
# máy dev, từ gốc repo
deploy/haproxy/install.sh                                  # console: skyline-console-v2.cfg, :8090
deploy/haproxy/install.sh install skyline-scheduler.cfg    # scheduler leader: skyline-scheduler.cfg, :8787
```

Script làm lần lượt:

1. Chép file `.cfg` vào `/etc/kolla/config/haproxy/services.d/` trên `10.0.29.5`. Như vậy các lần `kolla-ansible reconfigure` sau vẫn render ra cùng file này.
2. Xử lý từng controller, **node standby trước, node giữ VIP cuối**:
   1. Đặt file vào `/etc/kolla/haproxy/services.d/` (host) và chép vào `/etc/haproxy/services.d/` trong container `haproxy`.
   2. Kiểm tra bằng `haproxy -c`. **Lỗi thì gỡ file ở cả hai chỗ rồi dừng**, cấu hình đang chạy không bị đụng tới.
   3. Gửi `kill -USR2` cho master haproxy (chế độ `-W`). Kết nối đang mở không bị cắt.
3. Gọi `http://10.0.29.10:8090/audit-api/health` (console) hoặc `http://10.0.29.10:8787/api/v1/leader` (scheduler).

Muốn kiểm tra cấu hình mà không nạp, ví dụ sau khi sửa file `.cfg`:

```bash
scp deploy/haproxy/skyline-console-v2.cfg root@10.0.29.5:/tmp/scv2.cfg
ssh root@10.0.29.5 'scp /tmp/scv2.cfg root@10.0.29.11:/tmp/ && ssh root@10.0.29.11 \
  "docker exec -i haproxy haproxy -c -f /etc/haproxy/haproxy.cfg -f /etc/haproxy/services.d/ -f /dev/stdin < /tmp/scv2.cfg; rm -f /tmp/scv2.cfg"'
```

Kết quả mong đợi: `Configuration file is valid`.

* Khi đang **cài lần đầu**, lỗi `has the same name as frontend ...` nghĩa là tên đã trùng với một service có sẵn. Phải đổi tên.
* Khi **file đã được cài rồi**, lỗi trùng tên với chính `services.d//skyline-console-v2.cfg` là bình thường: đó là bản đang chạy.

### 3.8. Kiểm tra, rồi chuyển người dùng sang

Làm theo [mục 5](#5-kiểm-tra-sau-triển-khai). Đạt hết thì báo người dùng dùng `http://10.0.29.10:8090`. Stack `10.0.29.5:8080` **giữ nguyên ít nhất 1 tuần** làm đường lui.

### 3.9. Chuyển backup-scheduler sang controller (Phase B)

Chỉ làm **một lần**, trên cụm đang chạy Phase A, tức là scheduler còn chạy trên `10.0.29.5` với `state.json`. Đã làm trên lab ngày 2026-12-21.

**Trước khi bắt đầu:**
* Không có run nào đang chạy. Lịch kế tiếp còn xa ít nhất 30 phút (lệnh ở [mục 4](#4-cập-nhật), bản cho `state.json`).
* Thời gian gián đoạn: trang Backup Schedules lỗi từ bước 3 tới hết bước 6, khoảng 5 phút. Không có lịch nào bị chạy trong lúc đó.

1. **DB và user:** làm phần scheduler của [3.2](#32-tạo-database-bảng-và-user), rồi chạy `deploy/proxysql-user.sh /etc/kolla/audit-proxy/proxysql-scheduler_app.yaml` ([3.3](#33-khai-báo-user-trong-proxysql)).
2. **Kiểm tra đăng nhập qua VIP** (trên `10.0.29.5`). Phải ra dòng `scheduler` với `holder` rỗng:
   ```bash
   set -a; . /etc/kolla/audit-proxy/scheduler-db.env; set +a
   echo "SELECT * FROM skyline_scheduler.leases;" | MYSQL_PWD="$DB_PASSWORD" docker run --rm -i --network host -e MYSQL_PWD \
     10.0.29.5:5000/openstack.kolla/mariadb-server:2026.1-ubuntu-noble mariadb -h10.0.29.10 -uscheduler_app --skip-ssl --table
   ```
3. **Dừng scheduler cũ, sao lưu state, chuyển state vào DB** (trên `10.0.29.5`):
   ```bash
   cd /opt/skyline-console-new
   docker build -q -t 10.0.29.5:5000/skyline/backup-scheduler:migrate backup-scheduler
   docker stop skyline-console-backup-scheduler-1
   umask 077; docker cp skyline-console-backup-scheduler-1:/data/state.json state.json.bak-$(date +%Y%m%d%H%M%S)
   docker run --rm --network host -v skyline-console_backup-scheduler-data:/data:ro \
     --env-file /etc/kolla/audit-proxy/scheduler-db.env -e DB_HOST=10.0.29.10 \
     10.0.29.5:5000/skyline/backup-scheduler:migrate node scripts/migrate-state.js /data/state.json
   ```
   * Kết quả mong đợi: `imported N schedule(s) and M run(s)`.
   * Script từ chối chạy khi có một scheduler đang giữ lease. Chạy lại nhiều lần vẫn an toàn, vì các dòng được upsert.
4. **HAProxy:** `deploy/haproxy/install.sh install skyline-scheduler.cfg`. Backend còn DOWN cho tới bước 5, điều này là bình thường.
5. **Rollout lên controller:** `TARGET=controllers deploy/redeploy.sh backup-scheduler`.
   * audit-proxy trên mỗi node được tạo lại, vì `UPSTREAM_SCHEDULER` đổi sang `http://10.0.29.10:8787`.
   * Node đầu tiên trở thành leader. Bước cuối phải in `scheduler leader {"role":"leader"}`.
6. **Trỏ stack đường lui sang VIP** (máy dev):
   ```bash
   scp deploy/docker-compose.lab.yml root@10.0.29.5:/opt/skyline-console-new/
   ssh root@10.0.29.5 'cd /opt/skyline-console-new && docker compose -f docker-compose.lab.yml up -d'
   ```
   audit-proxy trên `10.0.29.5` được tạo lại với `UPSTREAM_SCHEDULER=http://10.0.29.10:8787`. Container scheduler cũ vẫn ở trạng thái `Exited`.
7. **Kiểm tra** theo [5.2](#52-qua-vip-và-haproxy) và [5.4](#54-failover).
   * Trang Backup Schedules trên cả `:8090` và `:8080` phải thấy đủ lịch, với `next_run` như cũ.
   * Giữ lại `state.json.bak-*` và volume `skyline-console_backup-scheduler-data` cho tới khi bỏ đường lui.

## 4. Cập nhật

Chạy từ gốc repo trên máy dev:

```bash
# controller (bản người dùng đang dùng)
TARGET=controllers deploy/redeploy.sh                     # console + audit-proxy + backup-scheduler
TARGET=controllers deploy/redeploy.sh console             # chỉ giao diện
TARGET=controllers deploy/redeploy.sh audit-proxy         # chỉ audit-proxy
TARGET=controllers deploy/redeploy.sh backup-scheduler    # chỉ scheduler
TARGET=controllers NODES="10.0.29.12" deploy/redeploy.sh console   # một node

# Deployment Node (stack đường lui :8080: console + audit-proxy)
deploy/redeploy.sh

SKIP_TESTS=1 ...                                      # bỏ qua test cục bộ
```

* **Nên commit trước khi cập nhật controller:** tag image lấy theo commit, và rollback ([mục 8](#8-rollback-và-gỡ-bỏ)) chọn image theo tag.
* Trong lúc một node đang được cập nhật (khoảng 10–40 giây), HAProxy loại node đó khỏi pool. Người dùng đang gắn vào node ấy có thể gặp vài request lỗi.
* **`backup-scheduler` chỉ cập nhật bằng `TARGET=controllers`.** Chế độ lab từ chối, vì một scheduler thứ hai sẽ làm mọi lịch chạy hai lần.
* **Cập nhật scheduler theo kiểu cuốn chiếu là an toàn:**
  * Khi container leader dừng, nó dừng run đang dở ở bước kế tiếp và ghi lại kết quả. Sau đó nó nhả lease, và một standby lên thay trong vòng 1 giây.
  * Một run bị dừng như vậy sẽ thành `error` với lỗi `service stopped while backup … was …; it goes on in Cinder`. Backup trong Cinder vẫn chạy tiếp, còn retention được làm ở lần chạy sau.
* **Trước khi cập nhật hoặc restart `backup-scheduler`,** kiểm tra không có lần chạy nào đang dở (trên `10.0.29.5`):
  ```bash
  set -a; . /etc/kolla/audit-proxy/scheduler-db.env; set +a
  echo "SELECT COUNT(*) AS running FROM skyline_scheduler.runs WHERE JSON_VALUE(doc,'$.status')='running';
        SELECT MIN(JSON_VALUE(doc,'$.next_run')) AS next_run FROM skyline_scheduler.schedules WHERE JSON_VALUE(doc,'$.enabled')='true';
        SELECT holder, expires_at FROM skyline_scheduler.leases;" \
    | MYSQL_PWD="$DB_PASSWORD" docker run --rm -i --network host -e MYSQL_PWD \
      10.0.29.5:5000/openstack.kolla/mariadb-server:2026.1-ubuntu-noble mariadb -h10.0.29.10 -uscheduler_app --skip-ssl --table
  ```
  Trước Phase B, khi state còn trong `state.json`, kiểm tra bằng lệnh sau:
  ```bash
  ssh root@10.0.29.5 'docker exec skyline-console-backup-scheduler-1 node -e "
    const s=require(\"/data/state.json\");
    console.log(\"running:\",Object.values(s.runs||{}).filter(r=>r.status===\"running\").length);
    console.log(\"next:\",Object.values(s.schedules||{}).filter(x=>x.enabled).map(x=>x.next_run).sort()[0]||\"-\")"'
  ```
* Sửa cấu hình HAProxy thì sửa file `.cfg` trong `deploy/haproxy/`, rồi chạy lại `deploy/haproxy/install.sh install <file>`.
* Sau khi cập nhật console, người dùng nhấn **Ctrl+F5** để bỏ JavaScript cũ trong cache.

Cập nhật bản thường không cần đụng tới database, ProxySQL hay Skyline Kolla.

**Ngoại lệ: bản audit-proxy thêm cột mới vào `audit_events`** (ví dụ cột `details`, 2026-12-22). Phải chạy job retention một lần **trước** khi cập nhật audit-proxy. Job này chạy `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` bằng user `audit_maint`; user `audit_app` của proxy không có quyền ALTER. Nếu cập nhật proxy trước, mọi lệnh INSERT sẽ lỗi và sự kiện bị bỏ (`dropped` tăng).

Job retention của image cũ chưa biết cột mới, nên lần đầu chạy lệnh ALTER trực tiếp (trên `10.0.29.5`). Lệnh này chạy lại nhiều lần vẫn an toàn:

```bash
set -a; . /etc/kolla/audit-proxy/maint.env; set +a
echo 'ALTER TABLE skyline_audit.audit_events ADD COLUMN IF NOT EXISTS `details` VARCHAR(2048) NULL AFTER `fields`;' \
  | MYSQL_PWD="$DB_MAINT_PASSWORD" docker run --rm -i --network host -e MYSQL_PWD \
    10.0.29.5:5000/openstack.kolla/mariadb-server:2026.1-ubuntu-noble mariadb -h10.0.29.10 -uaudit_maint --skip-ssl
```

Các lần sau, `audit-maint.sh` của image mới tự chạy lệnh này mỗi ngày.

## 5. Kiểm tra sau triển khai

### 5.1. Từng controller

```bash
ssh root@10.0.29.5 'for n in 10.0.29.11 10.0.29.12 10.0.29.13; do echo "## $n"; ssh root@$n "
  curl -s http://$n:8091/audit-api/health; echo                                       # {\"status\":\"ok\",...}
  curl -s -o /dev/null -w \"scheduler %{http_code}\n\" http://$n:8091/scheduler-api/health   # 200
  curl -s -o /dev/null -w \"console   %{http_code}\n\" http://$n:8091/                         # 200
  curl -s http://$n:8787/api/v1/health; echo                                           # \"role\":\"leader\" hoặc \"standby\"
  cd /opt/skyline-console-new && docker compose -f docker-compose.controller.yml ps --format \"{{.Name}} {{.Status}}\""; done'
```

### 5.2. Qua VIP và HAProxy

```bash
ssh root@10.0.29.5 '
  curl -s http://10.0.29.10:8090/audit-api/health; echo
  curl -s -o /dev/null -w "console   %{http_code}\n" http://10.0.29.10:8090/
  curl -s -o /dev/null -w "scheduler %{http_code}\n" http://10.0.29.10:8090/scheduler-api/health
  curl -s -o /dev/null -w "skyline-kolla %{http_code}\n" http://10.0.29.10:9999/        # vẫn 200
  curl -s http://10.0.29.10:8787/api/v1/leader; echo                                     # {"role":"leader"}
  for b in skyline_console_v2_back skyline_scheduler_back; do echo "## $b"
    ssh root@10.0.29.11 "echo \"show servers state $b\" |
      docker exec -i haproxy socat stdio /var/lib/kolla/haproxy/haproxy.sock | awk \"NR>2{print \\\$4, \\\$6}\""; done'
```

Cột thứ hai là trạng thái server: `2` nghĩa là RUNNING, `0` nghĩa là DOWN.
* `skyline_console_v2_back`: cả 3 node phải là `2`.
* `skyline_scheduler_back`: **đúng một** node là `2` (leader), hai node còn lại là `0`. Đây là trạng thái bình thường.

### 5.3. IP thật của client

1. Từ máy của bạn:
   ```bash
   curl -s -o /dev/null -H "X-Forwarded-For: 6.6.6.6" http://10.0.29.10:8090/realip-check-123
   ```
2. Tìm request đó trong log nginx của cả 3 node:
   ```bash
   ssh root@10.0.29.5 'for n in 10.0.29.11 10.0.29.12 10.0.29.13; do
     ssh root@$n "docker logs --since 2m skyline-console-console-1 2>&1 | grep realip-check"; done'
   ```
3. Cột đầu của dòng log phải là **IP máy bạn**:
   * Ra `6.6.6.6` nghĩa là header giả lọt qua. Kiểm tra `del-header` trong file `.cfg`.
   * Ra `172.x.x.x` hoặc `10.0.29.1x` nghĩa là thiếu `set_real_ip_from` trong `nginx.conf`.

### 5.4. Failover

1. Trên node đang phục vụ bạn, tắt console: `docker stop skyline-console-console-1`.
2. Gửi request qua VIP: sau khoảng 6 giây vẫn phải trả 200, và HAProxy đánh dấu node đó là `0`.
3. Bật lại: `docker start skyline-console-console-1`. Node phải tự về `2`.
4. Làm tương tự với `skyline-console-audit-proxy-1`.

Kết quả lần chạy 2026-12-21: tắt console trên `.11`, 20/20 request qua VIP thành công.

**Scheduler:**
1. Tìm leader: `curl -s http://10.0.29.1x:8787/api/v1/health` trên từng node, hoặc xem cột `holder` của `skyline_scheduler.leases`.
2. Trên node leader: `docker stop skyline-console-backup-scheduler-1`. Gọi `http://10.0.29.10:8787/api/v1/leader` mỗi giây: sau vài giây phải trả `200` từ node khác. Log node mới có `became leader`.
3. Thử chết đột ngột: `docker kill skyline-console-backup-scheduler-1` trên leader mới. VIP mất leader khoảng 15–20 giây (chờ lease hết hạn), rồi một node khác lên.
4. Bật lại các container đã dừng (`docker start …`). Chúng lên ở vai trò `standby`.

Kết quả lần chạy 2026-12-21:
* `docker stop` leader `.11`: `.12` lên leader trong vòng 1 giây. VIP chỉ lỗi 2 lần trong 40 lần gọi (khoảng 6 giây, do HAProxy cần 2 lần check).
* `docker kill` leader `.12`: VIP không có leader trong 15 giây, sau đó `.13` lên.

### 5.5. Giao diện

1. Đăng nhập `http://10.0.29.10:8090`.
2. **Maintenance → Audit Logs** (admin) hoặc **My Activity** (người dùng thường): phải có dòng Login, với đủ user, project và **IP máy bạn**.
3. Tạo rồi xóa một volume thử: Audit Logs phải có hai dòng tương ứng.
4. **Storage → Backup Schedules**: danh sách lịch giống trước khi chuyển (Phase B). **Create** phải hiện bảng chọn instance.
5. Thử backup:
   1. Tạo lịch trên một VM thử, bấm "Run now".
   2. Xem tab Run Details.
   3. Trong Audit Logs (lọc nguồn Scheduler) phải có các dòng `Backup Schedule Run` / `Backup Volume`.
6. **Network → Port Mirroring** chỉ hiện khi Neutron bật extension `taas`. Kiểm tra bằng `openstack extension list --network | grep -iE "taas|tap"`.

### 5.6. Retention

Sau 03:17, kiểm tra trên node giữ VIP:

```bash
journalctl -t skyline-audit-maint --since today     # hoặc: grep skyline-audit-maint /var/log/syslog
```

Lần chạy đầu tiên sẽ tách partition `pmax` thành các partition theo tháng.

## 6. Bản đồ cấu hình

| Thành phần | File / biến | Ghi chú |
| --- | --- | --- |
| Compose controller | `deploy/docker-compose.controller.yml` → `/opt/skyline-console-new/` trên 3 controller | Image và `NODE_IP` lấy từ `.env` (do `redeploy.sh` ghi). Bí mật nạp bằng `env_file`. Luôn chạy với `-f docker-compose.controller.yml` |
| Compose Deployment Node | `deploy/docker-compose.lab.yml` → `/opt/skyline-console-new/` trên `10.0.29.5` | Luôn chạy với `-f docker-compose.lab.yml` |
| `.env` trên controller | `NODE_IP`, `CONSOLE_IMAGE`, `AUDIT_PROXY_IMAGE`, `SCHEDULER_IMAGE` | Sửa tay để rollback image ([mục 8](#8-rollback-và-gỡ-bỏ)) |
| HAProxy | `deploy/haproxy/skyline-console-v2.cfg` (`:8090`) và `skyline-scheduler.cfg` (`:8787`, check `/api/v1/leader`) → `/etc/kolla/config/haproxy/services.d/` (Deployment Node) và `/etc/kolla/haproxy/services.d/` (controller) | Cài hoặc gỡ bằng `deploy/haproxy/install.sh [install\|remove] [file]` |
| User ProxySQL | `/etc/kolla/proxysql/users/{audit_app,audit_maint,scheduler_app}.yaml` trên 3 controller | Thêm hoặc cập nhật bằng `deploy/proxysql-user.sh`, không cần restart |
| nginx của console | `nginx.conf` | `/api/`, `/scheduler-api/`, `/audit-api/` → `audit-proxy:8788`. Có `set_real_ip_from 10.0.29.0/24, 172.16.0.0/12`. **Không được có BOM** |
| audit-proxy | `DB_HOST`, `DB_USER`, `KEYSTONE_URL`, `UPSTREAM_API`, `UPSTREAM_SCHEDULER`, `UPSTREAM_CINDER`, `RETENTION_DAYS`, `AUDIT_INTERNAL_SECRET`, `OPENSEARCH_URL`, `RATE_LIMIT_*` | `UPSTREAM_SCHEDULER=http://10.0.29.10:8787` (scheduler leader) trên controller và trên `10.0.29.5`. Bảng đầy đủ: `audit-proxy/README.md` |
| backup-scheduler | `STORE=mariadb`, `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `NODE_NAME`, `LEASE_TTL_SECONDS` (15), `LEASE_RENEW_SECONDS` (5), `KEYSTONE_URL`, `CINDER_URL`, `AUDIT_URL`, `TZ`, `MAX_VMS_PER_SCHEDULE`, `RUN_MAX_HOURS`, `MAX_CONCURRENT_RUNS`, `SCHEDULER_SECRET`, `AUDIT_INTERNAL_SECRET` | Bảng đầy đủ: `backup-scheduler/README.md`, `docs/BACKUP_SCHEDULER.md` |
| DB của scheduler | `skyline_scheduler` (`schedules`, `runs`, `leases`), user `scheduler_app` | `backup-scheduler/sql/schema.sql`, `scripts/provision-db.sh`, `scripts/migrate-state.js` |
| Retention | `deploy/audit-maint.sh`, `/etc/cron.d/skyline-audit-maint` (03:17) | Chỉ chạy trên node giữ VIP. Dùng `db.env` + `maint.env` |
| Network Logs | `globals.yml`, `config/neutron/ml2_conf.ini`, `config/fluentd/filter/02-ovn-controller-utc.conf`, `OPENSEARCH_URL` | `docs/NETWORK_LOGS.md` |
| Bí mật, Deployment Node | `/etc/kolla/audit-proxy/{db.env,maint.env,scheduler.env,scheduler-db.env,proxysql-*.yaml}` | `0600`, root. Bản gốc |
| Bí mật, controller | `/etc/skyline-console/{db.env,maint.env,scheduler.env,scheduler-db.env}` | `0600`, root. **Giống hệt bản gốc**. **Không** đưa vào git hay tài liệu |
| Log container | driver `syslog`, tag = tên container | Trên controller: `/var/log/syslog` của từng node. `docker logs` vẫn dùng được |
| Phát triển cục bộ | `vite.config.js` | `AUDIT_PROXY_URL`, `SCHEDULER_URL`. SQLite (`DB_DRIVER=sqlite`) chỉ dùng cho test và máy dev, **không dùng cho lab** |

## 7. Vận hành hằng ngày

```bash
# trên một controller
cd /opt/skyline-console-new
C="docker compose -f docker-compose.controller.yml"
$C ps
$C logs --tail 50 audit-proxy
$C restart audit-proxy
$C up -d --force-recreate console
$C logs --tail 50 backup-scheduler                   # "became leader" / "stepping down: ..."
curl -s http://$(hostname -I | awk '{print $1}'):8787/api/v1/health; echo   # vai trò của bản trên node này
```

* **Khi một controller chết:** HAProxy tự loại node đó, console vẫn chạy trên 2 node còn lại. Nếu đó là node giữ VIP, keepalived chuyển VIP sang node khác: HAProxy ở node mới đã có sẵn cấu hình, nên không cần làm gì.
* **Khi controller đang giữ lease scheduler chết:** sau 15–20 giây một node khác lên leader. Lịch đến hạn trong khoảng đó sẽ chạy ngay khi leader mới lên, không bị bỏ và không bị chạy hai lần. Run đang dở trên node chết thành `error` (`interrupted by service restart or failover`).
* **Khi `10.0.29.5` chết:**
  * Console và lịch backup vẫn chạy.
  * Không cập nhật được image, vì máy build nằm trên node này.
* **Khi audit-proxy trên mọi node mất DB:** console vẫn chạy. Sự kiện xếp hàng trong RAM: `queued` trong `/audit-api/health` tăng dần, quá `MAX_QUEUE` thì bị bỏ (`dropped`).
* **Khi scheduler mất DB:**
  * Leader không gia hạn được lease, nên tự nghỉ: dừng runner và trả `503`. Trang Backup Schedules báo lỗi, và lịch tạm dừng.
  * DB về thì một bản lấy lại lease, nạp state, và chạy các lịch đã quá hạn.
* **Sao lưu cần giữ:**
  * `/etc/kolla/audit-proxy/`, đặc biệt `scheduler.env`.
  * Database `skyline_audit` và `skyline_scheduler` nằm trong Galera, nên đi theo mariabackup của cụm.
  * `state.json.bak-*` và volume `skyline-console_backup-scheduler-data` trên `10.0.29.5`: bản trước Phase B, giữ tới khi bỏ đường lui.
* **Đổi secret:**
  1. Sửa bản gốc trên `10.0.29.5`.
  2. Xóa `/etc/skyline-console/` trên 3 controller.
  3. Chạy `TARGET=controllers deploy/redeploy.sh`: script chép lại secret, rồi `up -d` tạo lại container.

  **Không đổi `SCHEDULER_SECRET`** (xem 3.4).
* **Sau mỗi lần Kolla `reconfigure` hoặc `upgrade` loadbalancer:**
  * Kiểm tra `skyline-console-v2.cfg` và `skyline-scheduler.cfg` vẫn còn trong `/etc/kolla/haproxy/services.d/` trên cả 3 node.
  * Kiểm tra `proxysql/users/{audit_app,audit_maint,scheduler_app}.yaml` vẫn còn.
  * Nếu mất, chạy lại `deploy/haproxy/install.sh install <file>` hoặc `deploy/proxysql-user.sh` (bước 3.3).

## 8. Rollback và gỡ bỏ

### 8.1. Về image trước trên controller

1. Xem các tag còn trên node:
   ```bash
   ssh root@10.0.29.5 'ssh root@10.0.29.11 "docker images --format \"{{.Repository}}:{{.Tag}} {{.CreatedSince}}\" | grep skyline"'
   ```
2. Trên **từng** controller: sửa `CONSOLE_IMAGE` / `AUDIT_PROXY_IMAGE` / `SCHEDULER_IMAGE` trong `/opt/skyline-console-new/.env` về tag trước, rồi chạy:
   ```bash
   cd /opt/skyline-console-new && docker compose -f docker-compose.controller.yml up -d --pull never
   ```

Cách khác: checkout commit cũ rồi chạy `TARGET=controllers deploy/redeploy.sh`.

### 8.2. Bỏ HA, quay về Deployment Node

1. Báo người dùng quay lại `http://10.0.29.5:8080`.
2. **Làm [8.5](#85-đưa-backup-scheduler-về-deployment-node) trước**, nếu không thì lịch backup dừng hẳn.
3. Gỡ HAProxy: `deploy/haproxy/install.sh remove` và `deploy/haproxy/install.sh remove skyline-scheduler.cfg`.
4. Trên từng controller:
   ```bash
   cd /opt/skyline-console-new && docker compose -f docker-compose.controller.yml down
   rm -f /etc/cron.d/skyline-audit-maint
   ```
5. Cron retention khi đó phải chạy ở nơi khác. Ví dụ trên `10.0.29.5`, theo lệnh trong `audit-proxy/README.md`, nhớ thêm `--env-file /etc/kolla/audit-proxy/db.env`.

### 8.3. Về mã cũ trên Deployment Node

Lấy lại mã cũ rồi chạy `deploy/redeploy.sh`. Không cần đụng DB: `retention: {"keep_last": n}` và các lịch `volume_id` cũ vẫn hợp lệ.

Bản `docker-compose.lab.yml` trước khi mở cổng 8787 được lưu ở `/opt/skyline-console-new/docker-compose.lab.yml.bak-<thời gian>`.

Mã trước Phase B không đọc được DB `skyline_scheduler`. Muốn về mã đó thì làm 8.5 trước.

### 8.5. Đưa backup-scheduler về Deployment Node

Dùng khi cụm scheduler trên controller hỏng mà chưa sửa kịp.

1. **Dừng cả 3 bản trên controller trước.** Hai scheduler cùng chạy sẽ làm mọi lịch chạy hai lần.
   ```bash
   ssh root@10.0.29.5 'for n in 10.0.29.11 10.0.29.12 10.0.29.13; do ssh root@$n "docker stop skyline-console-backup-scheduler-1"; done'
   ```
2. **State:**
   * Nếu đã có thay đổi sau khi chuyển (lịch mới, run mới) thì state mới nhất nằm trong DB. Xuất từng lịch qua API trước khi dừng, hoặc tạo lại lịch bằng tay.
   * `state.json` trong volume cũ là bản tại lúc chuyển. Bản sao nằm ở `/opt/skyline-console-new/state.json.bak-*`.
3. Trên `10.0.29.5`:
   ```bash
   cd /opt/skyline-console-new
   echo 'UPSTREAM_SCHEDULER=http://backup-scheduler:8787' >> .env
   docker compose -f docker-compose.lab.yml --profile standalone up -d
   ```
4. Trên từng controller, cho audit-proxy gọi scheduler trên `10.0.29.5`: sửa `UPSTREAM_SCHEDULER` trong `docker-compose.controller.yml` thành `http://10.0.29.5:8787`, rồi chạy `docker compose -f docker-compose.controller.yml up -d audit-proxy`.
5. Quay lại HA: xóa dòng `UPSTREAM_SCHEDULER` trong `.env` trên `10.0.29.5`, rồi làm lại [3.9](#39-chuyển-backup-scheduler-sang-controller-phase-b) từ bước 3. `migrate-state.js` ghi đè các dòng trùng id.

### 8.4. Gỡ hẳn

1. Làm 8.2.
2. Trên `10.0.29.5`: `docker compose -f docker-compose.lab.yml down`. Thêm `-v` thì xóa luôn dữ liệu scheduler.
3. Xóa `/etc/kolla/proxysql/users/{audit_app,audit_maint,scheduler_app}.yaml` trên 3 controller, rồi restart cuốn chiếu `proxysql`.
4. **Chỉ khi không cần giữ log và lịch backup nữa:**
   ```sql
   DROP USER 'audit_app'@'10.0.29.%'; DROP USER 'audit_maint'@'10.0.29.%'; DROP DATABASE skyline_audit;
   DROP USER 'scheduler_app'@'10.0.29.%'; DROP DATABASE skyline_scheduler;
   ```
5. Xóa `/etc/skyline-console/` trên 3 controller.

## 9. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
| --- | --- | --- |
| `no configuration file provided: not found` | Thiếu `-f docker-compose.controller.yml` / `-f docker-compose.lab.yml` | Thêm `-f ...`, hoặc dùng `deploy/redeploy.sh` |
| `redeploy.sh` dừng ở một node với `health …: 000` | audit-proxy không lên (thiếu secret, DB từ chối) hoặc port `8091` bị chiếm | Trên node đó: `docker compose -f docker-compose.controller.yml ps` / `logs audit-proxy`; `ss -ltnp \| grep 8091`. Các node sau vẫn giữ bản cũ |
| `no image yet for console, audit-proxy or backup-scheduler` | Lần đầu chỉ deploy một service lên node mới | Chạy `TARGET=controllers deploy/redeploy.sh` (cả ba service) |
| `backup-scheduler runs on the controllers (TARGET=controllers)` | Gọi `deploy/redeploy.sh backup-scheduler` ở chế độ lab | Dùng `TARGET=controllers`. Rollback về node deploy: [8.5](#85-đưa-backup-scheduler-về-deployment-node) |
| `run backup-scheduler/scripts/provision-db.sh first` | Chưa có `/etc/kolla/audit-proxy/scheduler-db.env` | Làm phần scheduler của [3.2](#32-tạo-database-bảng-và-user) |
| `haproxy check failed … nothing reloaded` | File `.cfg` sai cú pháp hoặc trùng tên service | Kiểm tra bằng lệnh `haproxy -c` ở 3.7. HAProxy đang chạy không bị ảnh hưởng |
| VIP `:8090` không trả lời, các node `:8091` vẫn tốt | Service HAProxy mất sau Kolla reconfigure/upgrade, hoặc chưa cài | `ls /etc/kolla/haproxy/services.d/` trên node giữ VIP; chạy lại `deploy/haproxy/install.sh` |
| Một node luôn `0` (DOWN) trong `show servers state` | Console/audit-proxy trên node đó chết, hoặc HAProxy không tới được `<node>:8091` | `curl http://<node>:8091/audit-api/health` từ node giữ VIP |
| Audit Logs ghi IP `10.0.29.1x` hoặc `172.x` | `nginx.conf` thiếu `set_real_ip_from` | Xem 5.3 và [mục 1.3](#13-các-quyết-định-thiết-kế-cần-nhớ); cập nhật console |
| Mọi người cùng bị 429 khi đăng nhập | Như trên: mọi client bị gom chung một IP | Như trên |
| Backup Schedules lỗi 502/503, `curl http://10.0.29.10:8787/api/v1/leader` không ra `200` | Không có leader: cả 3 bản mất DB, hoặc chưa cài `skyline-scheduler.cfg` | `curl http://10.0.29.1x:8787/api/v1/health` từng node. Log có `lease renewal failed` thì kiểm tra DB/ProxySQL (dòng dưới) |
| Log scheduler `Access denied for user 'scheduler_app'` hoặc `lease renewal failed` lặp lại | ProxySQL chưa nạp user, hoặc mật khẩu trong `scheduler-db.env` khác DB | `deploy/proxysql-user.sh /etc/kolla/audit-proxy/proxysql-scheduler_app.yaml`; so `/etc/skyline-console/scheduler-db.env` với bản gốc |
| `skyline_scheduler_back` có 2 node `2` cùng lúc | Không xảy ra khi lease đúng. Có thể đồng hồ các controller lệch nhau nhiều giây | `chronyc tracking` trên 3 node. Fencing vẫn chặn ghi, nhưng phải sửa NTP |
| Log `stepping down: a state write failed` | Một lệnh ghi DB lỗi, hoặc bị fencing chặn vì lease đã sang node khác | Bản đó tự lấy lại lease và nạp lại state khi DB ổn. Lặp lại liên tục thì kiểm tra DB |
| Run lỗi `interrupted by service restart or failover` | Leader chết hoặc bị kill giữa lúc chạy | Bình thường khi failover. Backup trong Cinder vẫn có thể đã xong: kiểm tra trong Cinder |
| `migrate-state.js`: `a scheduler (...) holds the lease` | Còn một scheduler đang chạy và giữ lease | Dừng mọi bản, chờ 15 giây rồi chạy lại |
| mariadb CLI báo `TLS/SSL error: Certificate verification failure` | Client mới mặc định kiểm tra chứng chỉ TLS | Thêm `--skip-ssl` khi kiểm tra tay. Ứng dụng (mysql2) không bị ảnh hưởng |
| Container `console` khởi động lại liên tục, log `unknown directive "﻿server"` | `nginx.conf` có BOM UTF-8 | Bỏ 3 byte đầu `EF BB BF`, build lại image console |
| `audit-proxy` không ghi được DB / `Access denied for user 'audit_app'` | ProxySQL chưa nạp user | Kiểm tra 2 file yaml trên cả 3 controller rồi restart cuốn chiếu `proxysql` (bước 3.3) |
| Console 502 | audit-proxy cùng node đang khởi động lại hoặc đã dừng | `docker compose ... ps` và `logs audit-proxy`. Trên HA, HAProxy tự chuyển sang node khác. Skyline Kolla vẫn dùng được |
| Audit Logs trống dù có thao tác | `/api` không đi qua audit-proxy (dev server không đặt `AUDIT_PROXY_URL`) hoặc DB lỗi | Xem `/audit-api/health`: `queued` tăng mà không giảm nghĩa là không ghi được DB |
| Retention không chạy / bảng chỉ có `pmax` | Cron không ở node giữ VIP, thiếu `maint.env`, hoặc image trong `.env` đã bị xóa | `journalctl -t skyline-audit-maint`; chạy tay `/opt/skyline-console-new/audit-maint.sh` trên node giữ VIP |
| Lịch backup báo `volume is in-use and force_in_use is disabled` | Lịch cũ (một volume) chưa bật "Back up attached volumes" | Bật công tắc, hoặc tạo lịch mới theo VM (tự dùng `force`) |
| Lần chạy backup lỗi nhưng Audit không có dòng | `AUDIT_URL` hoặc `AUDIT_INTERNAL_SECRET` chưa đặt cho scheduler | Trên node leader: `docker exec skyline-console-backup-scheduler-1 env \| grep AUDIT` |
| Credential trong lịch không dùng được sau khi dựng lại scheduler | `SCHEDULER_SECRET` bị đổi hoặc mất | Khôi phục đúng secret cũ từ bản sao lưu. Nếu không được: sửa từng lịch và nhập lại credential |
| Menu Port Mirroring không hiện | Neutron chưa bật TaaS (`taas` / `tap-mirror`) | `openstack extension list --network \| grep -iE "taas\|tap"`; bật plugin TaaS qua Kolla |

## 10. Giới hạn và việc còn lại

* **Failover scheduler không tức thì:**
  * Node chết đột ngột thì có 15–20 giây không có leader. Trong lúc đó API scheduler trả lỗi; lịch đến hạn sẽ chạy trễ chứ không bị mất.
  * Run đang dở trên node chết thành `error`. Backup đã gửi sang Cinder vẫn chạy tiếp, nhưng retention của volume đó đợi tới lần chạy sau.
* **Lease dựa trên đồng hồ của các controller (NTP).** Lệch dưới vài giây không sao. Lệch lớn hơn `LEASE_TTL_SECONDS − LEASE_RENEW_SECONDS` (10 giây) có thể làm hai bản cùng tưởng mình là leader. Fencing vẫn chặn ghi state, nhưng không chặn được lệnh tạo backup đã gửi đi.
* **Build vẫn phụ thuộc `10.0.29.5`:** node này chết thì không cập nhật được console, nhưng console đang chạy vẫn phục vụ bình thường.
* **Log container trên controller** chỉ ghi vào syslog cục bộ. Chưa xác nhận rsyslog controller có chuyển tiếp về OpenSearch như Deployment Node hay không.
* **audit-proxy chỉ thấy lưu lượng đi qua `/api/` của console.** Thao tác gọi thẳng endpoint OpenStack (CLI, Horizon) cần Keystone audit (CADF), chưa làm.
* **Backup scheduler dùng driver backup của cụm** (Ceph pool `backups`, cùng cụm HDD với volume). Muốn chọn đích khác (NFS/NetApp/TrueNAS) cần thêm một dịch vụ `cinder-backup` thứ hai trong AZ riêng; chưa triển khai.

## 11. Adjutant (yêu cầu tài nguyên)

Tài liệu đầy đủ (tiếng Anh): [`docs/ADJUTANT.md`](../docs/ADJUTANT.md). Tóm tắt:

* **Chức năng:** người dùng gửi yêu cầu đổi quota (gói small/medium/large) hoặc xin project mới ở trang *Requests* (`/management/request`). Admin duyệt hoặc huỷ ở *Request Approval* (`/management/request-admin`). Không yêu cầu nào tự duyệt.
* **Đường đi:** console `/adjutant-api/` → audit-proxy (`UPSTREAM_ADJUTANT=http://10.0.29.10:5050`, ghi audit) → HAProxy VIP `:5050` → Adjutant trên 3 controller.
* **Mạng:** container dùng `network_mode: host`. Docker trên controller chạy `"iptables": false`, nên mạng bridge mới không có NAT và không gọi được VIP (Keystone, Nova, MariaDB…).
* **Secret:** `/etc/kolla/audit-proxy/adjutant/secrets.env` trên `10.0.29.5` (0600). Config render ra `/etc/skyline-console/adjutant.yaml` trên từng controller (0600, owner 42480).

Lệnh:

```bash
bash deploy/adjutant.sh provision   # một lần: DB adjutant, user ProxySQL, user/role/service/endpoint Keystone, render config
bash deploy/adjutant.sh             # build image, migrate DB (node đầu), cập nhật lần lượt 3 controller
bash deploy/haproxy/install.sh install skyline-adjutant.cfg   # frontend HAProxy :5050
```

Kiểm tra: `curl -s -o /dev/null -w '%{http_code}\n' http://10.0.29.10:5050/v1` trả `200`. Log: `journalctl -t skyline-adjutant-adjutant-1` trên controller.
