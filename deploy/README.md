# Runbook: Console mới (skyline-console-new) trên lab

> Viết cho: kỹ sư vận hành/phát triển cần dựng, cập nhật, kiểm tra hoặc gỡ bộ **console mới + audit-proxy + backup-scheduler** trên cụm lab `ngs-poc-openstack`.
>
> Trạng thái thực tế (2026-12-21):
> * **HA Phase A đã chạy**: console + audit-proxy active/active trên 3 controller, sau Kolla HAProxy, tại **`http://10.0.29.10:8090`**.
> * `backup-scheduler` vẫn **một bản** trên Deployment Node `10.0.29.5` (Phase B sẽ chuyển sang HA).
> * Stack cũ trên `http://10.0.29.5:8080` (triển khai 2026-10-20) vẫn chạy làm đường lui.
> * Skyline của Kolla (`http://10.0.29.10:9999`) không bị thay thế và là giao diện dự phòng.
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

## 1. Kiến trúc

### 1.1. Các node

| Node | IP | Chạy gì |
| --- | --- | --- |
| `lab-controller-00` | `10.0.29.11` | `console` (`10.0.29.11:8091`), `audit-proxy`, cron retention |
| `lab-controller-01` | `10.0.29.12` | như trên |
| `lab-controller-02` | `10.0.29.13` | như trên |
| VIP (keepalived của Kolla) | `10.0.29.10` | HAProxy frontend `:8090` (console mới), `:9999` (Skyline Kolla), `:3306` (ProxySQL)… |
| `lab-deployment-00` | `10.0.29.5` | `backup-scheduler` (`10.0.29.5:8787`); nơi build image; stack cũ `:8080` (đường lui) |

Kiểm tra node nào đang giữ VIP: `ip -4 addr | grep 10.0.29.10`.

### 1.2. Luồng request

```text
Trình duyệt ─► VIP 10.0.29.10:8090  (Kolla HAProxy: skyline_console_v2_front, balance source, option forwardfor)
                 ├─► 10.0.29.11:8091 ┐
                 ├─► 10.0.29.12:8091 ├─ console (nginx + React) ─► audit-proxy:8788 (cùng node)
                 └─► 10.0.29.13:8091 ┘
audit-proxy ─┬─ /api/           ─► Skyline Kolla   http://10.0.29.10:9999
             ├─ /scheduler-api/ ─► backup-scheduler http://10.0.29.5:8787/api/v1
             ├─ /audit-api/     ─  API đọc log (xác thực token Keystone), log gói tin từ OpenSearch 10.0.29.10:9200
             └─ ghi sự kiện    ─► MariaDB Galera qua ProxySQL (VIP:3306), database skyline_audit
backup-scheduler ─ CINDER_URL=http://audit-proxy:8788/upstream/cinder/... ─► Cinder (qua audit-proxy trên 10.0.29.5)
backup-scheduler ─ AUDIT_URL=http://audit-proxy:8788 ─► báo kết quả từng lần chạy (audit-proxy trên 10.0.29.5)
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
* **Cửa sổ bảo trì ngắn:** chỉ cần khi restart cuốn chiếu `proxysql` (bước 3.3). Node giữ VIP sẽ gián đoạn DB vài giây.

Mọi bí mật đi qua file hoặc biến môi trường. **Không** viết mật khẩu vào lệnh, file compose hay tài liệu. Không có lệnh nào ở đây gửi bí mật qua máy dev.

## 3. Triển khai lần đầu

Các bước 3.1–3.4 chỉ làm **một lần cho cả cụm**. Nếu `/etc/kolla/audit-proxy/` trên `10.0.29.5` đã có `db.env`, `maint.env` và `scheduler.env` thì bỏ qua và làm từ bước 3.5.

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

### 3.3. Khai báo user trong ProxySQL, restart cuốn chiếu

ProxySQL đứng trước MariaDB và chỉ cho những user nó biết đăng nhập (bài học LL-KOLLA-3 / INC-17).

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

### 3.5. Dựng stack trên Deployment Node (backup-scheduler + đường lui)

```bash
# máy dev, từ gốc repo
deploy/redeploy.sh
```

Lệnh này dựng `console` (`:8080`), `audit-proxy` và `backup-scheduler` theo `deploy/docker-compose.lab.yml`. backup-scheduler publish `10.0.29.5:8787`, chỉ trên IP nội bộ, để audit-proxy trên controller gọi tới. Scheduler tự xác thực token Keystone của mọi request.

Kiểm tra từ cả 3 controller:

```bash
ssh root@10.0.29.5 'for n in 10.0.29.11 10.0.29.12 10.0.29.13; do
  ssh root@$n "curl -s -o /dev/null -w \"$n -> %{http_code}\n\" --max-time 5 http://10.0.29.5:8787/api/v1/health"; done'
```

Cả 3 dòng phải là `200`.

### 3.6. Dựng console + audit-proxy trên 3 controller

```bash
# máy dev, từ gốc repo
TARGET=controllers deploy/redeploy.sh
```

Script làm các bước sau, cuốn chiếu `10.0.29.11` → `.12` → `.13`:

1. Chạy test cục bộ, build thử console, kiểm tra `nginx.conf` không có BOM.
2. Upload mã nguồn lên `10.0.29.5`, build image tag `<version>-<git sha>`. Nếu working tree chưa commit thì tag có thêm `-dirty<thời gian>`.
3. Với từng node:
   1. Chép `docker-compose.controller.yml` và `audit-maint.sh` vào `/opt/skyline-console-new/`.
   2. Nếu node chưa có `/etc/skyline-console/{db,scheduler,maint}.env`: chép thẳng từ `/etc/kolla/audit-proxy/` trên Deployment Node sang (`0700`/`0600`).
   3. Nếu node chưa có image: `docker save | docker load`.
   4. Ghi `/opt/skyline-console-new/.env` gồm `NODE_IP`, `CONSOLE_IMAGE`, `AUDIT_PROXY_IMAGE`.
   5. Chạy `docker compose -f docker-compose.controller.yml up -d --pull never`.
   6. Chờ `http://<node>:8091/audit-api/health` trả 200, tối đa 90 giây. **Không đạt thì dừng cả rollout**, các node phía sau giữ nguyên bản cũ.
   7. Ghi cron `/etc/cron.d/skyline-audit-maint` với nội dung `17 3 * * * root /opt/skyline-console-new/audit-maint.sh`.

Mỗi node phải in ra `health 10.0.29.1x: 200`. Ở bước cuối "through the VIP", kết quả `000` là bình thường khi chưa làm bước 3.7.

### 3.7. Cài service HAProxy trên VIP

```bash
# máy dev, từ gốc repo
deploy/haproxy/install.sh
```

Script làm lần lượt:

1. Chép `deploy/haproxy/skyline-console-v2.cfg` vào `/etc/kolla/config/haproxy/services.d/` trên `10.0.29.5`. Như vậy các lần `kolla-ansible reconfigure` sau vẫn render ra cùng file này.
2. Xử lý từng controller, **node standby trước, node giữ VIP cuối**:
   1. Đặt file vào `/etc/kolla/haproxy/services.d/` (host) và chép vào `/etc/haproxy/services.d/` trong container `haproxy`.
   2. Kiểm tra bằng `haproxy -c`. **Lỗi thì gỡ file ở cả hai chỗ rồi dừng**, cấu hình đang chạy không bị đụng tới.
   3. Gửi `kill -USR2` cho master haproxy (chế độ `-W`). Kết nối đang mở không bị cắt.
3. Gọi `http://10.0.29.10:8090/audit-api/health`.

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

## 4. Cập nhật

Chạy từ gốc repo trên máy dev:

```bash
# controller (bản người dùng đang dùng)
TARGET=controllers deploy/redeploy.sh                 # console + audit-proxy
TARGET=controllers deploy/redeploy.sh console         # chỉ giao diện
TARGET=controllers deploy/redeploy.sh audit-proxy     # chỉ audit-proxy
TARGET=controllers NODES="10.0.29.12" deploy/redeploy.sh console   # một node

# Deployment Node (backup-scheduler, và stack đường lui :8080)
deploy/redeploy.sh backup-scheduler
deploy/redeploy.sh                                    # cả 3 dịch vụ trên 10.0.29.5

SKIP_TESTS=1 ...                                      # bỏ qua test cục bộ
```

* **Nên commit trước khi cập nhật controller:** tag image lấy theo commit, và rollback ([mục 8](#8-rollback-và-gỡ-bỏ)) chọn image theo tag.
* Trong lúc một node đang được cập nhật (khoảng 10–40 giây), HAProxy loại node đó khỏi pool. Người dùng đang gắn vào node ấy có thể gặp vài request lỗi.
* **Không** cập nhật `backup-scheduler` bằng `TARGET=controllers`: script từ chối, vì Phase A giữ scheduler trên `10.0.29.5`.
* **Trước khi cập nhật hoặc restart `backup-scheduler`,** kiểm tra không có lần chạy nào đang dở. Một run bị restart giữa chừng sẽ thành `interrupted by service restart`:
  ```bash
  ssh root@10.0.29.5 'docker exec skyline-console-backup-scheduler-1 node -e "
    const s=require(\"/data/state.json\");
    console.log(\"running:\",Object.values(s.runs||{}).filter(r=>r.status===\"running\").length);
    console.log(\"next:\",Object.values(s.schedules||{}).filter(x=>x.enabled).map(x=>x.next_run).sort()[0]||\"-\")"'
  ```
* Sửa cấu hình HAProxy thì sửa `deploy/haproxy/skyline-console-v2.cfg`, rồi chạy lại `deploy/haproxy/install.sh`.
* Sau khi cập nhật console, người dùng nhấn **Ctrl+F5** để bỏ JavaScript cũ trong cache.

Cập nhật bản thường không cần đụng tới database, ProxySQL hay Skyline Kolla.

## 5. Kiểm tra sau triển khai

### 5.1. Từng controller

```bash
ssh root@10.0.29.5 'for n in 10.0.29.11 10.0.29.12 10.0.29.13; do echo "## $n"; ssh root@$n "
  curl -s http://$n:8091/audit-api/health; echo                                       # {\"status\":\"ok\",...}
  curl -s -o /dev/null -w \"scheduler %{http_code}\n\" http://$n:8091/scheduler-api/health   # 200
  curl -s -o /dev/null -w \"console   %{http_code}\n\" http://$n:8091/                         # 200
  cd /opt/skyline-console-new && docker compose -f docker-compose.controller.yml ps --format \"{{.Name}} {{.Status}}\""; done'
```

### 5.2. Qua VIP và HAProxy

```bash
ssh root@10.0.29.5 '
  curl -s http://10.0.29.10:8090/audit-api/health; echo
  curl -s -o /dev/null -w "console   %{http_code}\n" http://10.0.29.10:8090/
  curl -s -o /dev/null -w "scheduler %{http_code}\n" http://10.0.29.10:8090/scheduler-api/health
  curl -s -o /dev/null -w "skyline-kolla %{http_code}\n" http://10.0.29.10:9999/        # vẫn 200
  ssh root@10.0.29.11 "echo \"show servers state skyline_console_v2_back\" |
    docker exec -i haproxy socat stdio /var/lib/kolla/haproxy/haproxy.sock | awk \"NR>2{print \\\$4, \\\$6}\""'
```

Cột thứ hai là trạng thái server: `2` nghĩa là RUNNING, `0` nghĩa là DOWN. Cả 3 node phải là `2`.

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

### 5.5. Giao diện

1. Đăng nhập `http://10.0.29.10:8090`.
2. **Maintenance → Audit Logs** (admin) hoặc **My Activity** (người dùng thường): phải có dòng Login, với đủ user, project và **IP máy bạn**.
3. Tạo rồi xóa một volume thử: Audit Logs phải có hai dòng tương ứng.
4. **Storage → Backup Schedules → Create**: phải hiện bảng chọn instance.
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
| `.env` trên controller | `NODE_IP`, `CONSOLE_IMAGE`, `AUDIT_PROXY_IMAGE` | Sửa tay để rollback image ([mục 8](#8-rollback-và-gỡ-bỏ)) |
| HAProxy | `deploy/haproxy/skyline-console-v2.cfg` → `/etc/kolla/config/haproxy/services.d/` (Deployment Node) và `/etc/kolla/haproxy/services.d/` (controller) | Cài hoặc gỡ bằng `deploy/haproxy/install.sh [install\|remove]` |
| nginx của console | `nginx.conf` | `/api/`, `/scheduler-api/`, `/audit-api/` → `audit-proxy:8788`. Có `set_real_ip_from 10.0.29.0/24, 172.16.0.0/12`. **Không được có BOM** |
| audit-proxy | `DB_HOST`, `DB_USER`, `KEYSTONE_URL`, `UPSTREAM_API`, `UPSTREAM_SCHEDULER`, `UPSTREAM_CINDER`, `RETENTION_DAYS`, `AUDIT_INTERNAL_SECRET`, `OPENSEARCH_URL`, `RATE_LIMIT_*` | Trên controller: `UPSTREAM_SCHEDULER=http://10.0.29.5:8787`. Bảng đầy đủ: `audit-proxy/README.md` |
| backup-scheduler | `KEYSTONE_URL`, `CINDER_URL`, `AUDIT_URL`, `TZ`, `MAX_VMS_PER_SCHEDULE`, `RUN_MAX_HOURS`, `MAX_CONCURRENT_RUNS`, `SCHEDULER_SECRET`, `AUDIT_INTERNAL_SECRET` | Bảng đầy đủ: `backup-scheduler/README.md`, `docs/BACKUP_SCHEDULER.md` |
| Retention | `deploy/audit-maint.sh`, `/etc/cron.d/skyline-audit-maint` (03:17) | Chỉ chạy trên node giữ VIP. Dùng `db.env` + `maint.env` |
| Network Logs | `globals.yml`, `config/neutron/ml2_conf.ini`, `config/fluentd/filter/02-ovn-controller-utc.conf`, `OPENSEARCH_URL` | `docs/NETWORK_LOGS.md` |
| Bí mật, Deployment Node | `/etc/kolla/audit-proxy/{db.env,maint.env,scheduler.env,proxysql-*.yaml}` | `0600`, root. Bản gốc |
| Bí mật, controller | `/etc/skyline-console/{db.env,maint.env,scheduler.env}` | `0600`, root. **Giống hệt bản gốc**. **Không** đưa vào git hay tài liệu |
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

# trên 10.0.29.5 (backup-scheduler)
cd /opt/skyline-console-new
docker compose -f docker-compose.lab.yml logs --tail 50 backup-scheduler
```

* **Khi một controller chết:** HAProxy tự loại node đó, console vẫn chạy trên 2 node còn lại. Nếu đó là node giữ VIP, keepalived chuyển VIP sang node khác: HAProxy ở node mới đã có sẵn cấu hình, nên không cần làm gì.
* **Khi `10.0.29.5` chết:**
  * Console vẫn chạy.
  * Trang Backup Schedules lỗi 502 và lịch backup tạm dừng, cho tới khi node sống lại. Phase B sẽ xử lý chuyện này.
  * Không cập nhật được image, vì máy build nằm trên node này.
* **Khi audit-proxy trên mọi node mất DB:** console vẫn chạy. Sự kiện xếp hàng trong RAM: `queued` trong `/audit-api/health` tăng dần, quá `MAX_QUEUE` thì bị bỏ (`dropped`).
* **Sao lưu cần giữ:**
  * `/etc/kolla/audit-proxy/`, đặc biệt `scheduler.env`.
  * Volume `backup-scheduler-data` trên `10.0.29.5`.
  * Database `skyline_audit` nằm trong Galera, nên đi theo mariabackup của cụm.
* **Đổi secret:**
  1. Sửa bản gốc trên `10.0.29.5`.
  2. Xóa `/etc/skyline-console/` trên 3 controller.
  3. Chạy `TARGET=controllers deploy/redeploy.sh`: script chép lại secret, rồi `up -d` tạo lại container.

  **Không đổi `SCHEDULER_SECRET`** (xem 3.4).
* **Sau mỗi lần Kolla `reconfigure` hoặc `upgrade` loadbalancer:**
  * Kiểm tra `skyline-console-v2.cfg` vẫn còn trong `/etc/kolla/haproxy/services.d/` trên cả 3 node, và `proxysql/users/audit_*.yaml` vẫn còn.
  * Nếu mất, chạy lại `deploy/haproxy/install.sh` hoặc bước 3.3.

## 8. Rollback và gỡ bỏ

### 8.1. Về image trước trên controller

1. Xem các tag còn trên node:
   ```bash
   ssh root@10.0.29.5 'ssh root@10.0.29.11 "docker images --format \"{{.Repository}}:{{.Tag}} {{.CreatedSince}}\" | grep skyline"'
   ```
2. Trên **từng** controller: sửa `CONSOLE_IMAGE` / `AUDIT_PROXY_IMAGE` trong `/opt/skyline-console-new/.env` về tag trước, rồi chạy:
   ```bash
   cd /opt/skyline-console-new && docker compose -f docker-compose.controller.yml up -d --pull never
   ```

Cách khác: checkout commit cũ rồi chạy `TARGET=controllers deploy/redeploy.sh`.

### 8.2. Bỏ HA, quay về Deployment Node

1. Báo người dùng quay lại `http://10.0.29.5:8080`.
2. Gỡ HAProxy: `deploy/haproxy/install.sh remove`.
3. Trên từng controller:
   ```bash
   cd /opt/skyline-console-new && docker compose -f docker-compose.controller.yml down
   rm -f /etc/cron.d/skyline-audit-maint
   ```
4. Cron retention khi đó phải chạy ở nơi khác. Ví dụ trên `10.0.29.5`, theo lệnh trong `audit-proxy/README.md`, nhớ thêm `--env-file /etc/kolla/audit-proxy/db.env`.

### 8.3. Về mã cũ trên Deployment Node

Lấy lại mã cũ rồi chạy `deploy/redeploy.sh`. Không cần đụng DB: `retention: {"keep_last": n}` và các lịch `volume_id` cũ vẫn hợp lệ.

Bản `docker-compose.lab.yml` trước khi mở cổng 8787 được lưu ở `/opt/skyline-console-new/docker-compose.lab.yml.bak-<thời gian>`.

### 8.4. Gỡ hẳn

1. Làm 8.2.
2. Trên `10.0.29.5`: `docker compose -f docker-compose.lab.yml down`. Thêm `-v` thì xóa luôn dữ liệu scheduler.
3. Xóa `/etc/kolla/proxysql/users/audit_*.yaml` trên 3 controller, rồi restart cuốn chiếu `proxysql`.
4. **Chỉ khi không cần giữ log nữa:**
   ```sql
   DROP USER 'audit_app'@'10.0.29.%'; DROP USER 'audit_maint'@'10.0.29.%'; DROP DATABASE skyline_audit;
   ```
5. Xóa `/etc/skyline-console/` trên 3 controller.

## 9. Xử lý sự cố

| Hiện tượng | Nguyên nhân | Cách xử lý |
| --- | --- | --- |
| `no configuration file provided: not found` | Thiếu `-f docker-compose.controller.yml` / `-f docker-compose.lab.yml` | Thêm `-f ...`, hoặc dùng `deploy/redeploy.sh` |
| `redeploy.sh` dừng ở một node với `health …: 000` | audit-proxy không lên (thiếu secret, DB từ chối) hoặc port `8091` bị chiếm | Trên node đó: `docker compose -f docker-compose.controller.yml ps` / `logs audit-proxy`; `ss -ltnp \| grep 8091`. Các node sau vẫn giữ bản cũ |
| `no image for console or audit-proxy yet` | Lần đầu chỉ deploy một service lên node mới | Chạy `TARGET=controllers deploy/redeploy.sh` (cả hai service) |
| `haproxy check failed … nothing reloaded` | File `.cfg` sai cú pháp hoặc trùng tên service | Kiểm tra bằng lệnh `haproxy -c` ở 3.7. HAProxy đang chạy không bị ảnh hưởng |
| VIP `:8090` không trả lời, các node `:8091` vẫn tốt | Service HAProxy mất sau Kolla reconfigure/upgrade, hoặc chưa cài | `ls /etc/kolla/haproxy/services.d/` trên node giữ VIP; chạy lại `deploy/haproxy/install.sh` |
| Một node luôn `0` (DOWN) trong `show servers state` | Console/audit-proxy trên node đó chết, hoặc HAProxy không tới được `<node>:8091` | `curl http://<node>:8091/audit-api/health` từ node giữ VIP |
| Audit Logs ghi IP `10.0.29.1x` hoặc `172.x` | `nginx.conf` thiếu `set_real_ip_from` | Xem 5.3 và [mục 1.3](#13-các-quyết-định-thiết-kế-cần-nhớ); cập nhật console |
| Mọi người cùng bị 429 khi đăng nhập | Như trên: mọi client bị gom chung một IP | Như trên |
| Backup Schedules lỗi 502 trên console HA | `10.0.29.5:8787` không tới được (node deploy chết, scheduler dừng, firewall) | Từ controller: `curl http://10.0.29.5:8787/api/v1/health`; trên `10.0.29.5`: `docker compose -f docker-compose.lab.yml ps` |
| Container `console` khởi động lại liên tục, log `unknown directive "﻿server"` | `nginx.conf` có BOM UTF-8 | Bỏ 3 byte đầu `EF BB BF`, build lại image console |
| `audit-proxy` không ghi được DB / `Access denied for user 'audit_app'` | ProxySQL chưa nạp user | Kiểm tra 2 file yaml trên cả 3 controller rồi restart cuốn chiếu `proxysql` (bước 3.3) |
| Console 502 | audit-proxy cùng node đang khởi động lại hoặc đã dừng | `docker compose ... ps` và `logs audit-proxy`. Trên HA, HAProxy tự chuyển sang node khác. Skyline Kolla vẫn dùng được |
| Audit Logs trống dù có thao tác | `/api` không đi qua audit-proxy (dev server không đặt `AUDIT_PROXY_URL`) hoặc DB lỗi | Xem `/audit-api/health`: `queued` tăng mà không giảm nghĩa là không ghi được DB |
| Retention không chạy / bảng chỉ có `pmax` | Cron không ở node giữ VIP, thiếu `maint.env`, hoặc image trong `.env` đã bị xóa | `journalctl -t skyline-audit-maint`; chạy tay `/opt/skyline-console-new/audit-maint.sh` trên node giữ VIP |
| Lịch backup báo `volume is in-use and force_in_use is disabled` | Lịch cũ (một volume) chưa bật "Back up attached volumes" | Bật công tắc, hoặc tạo lịch mới theo VM (tự dùng `force`) |
| Lần chạy backup lỗi nhưng Audit không có dòng | `AUDIT_URL` hoặc `AUDIT_INTERNAL_SECRET` chưa đặt cho scheduler | `docker exec skyline-console-backup-scheduler-1 env \| grep AUDIT` |
| Credential trong lịch không dùng được sau khi dựng lại scheduler | `SCHEDULER_SECRET` bị đổi hoặc mất | Khôi phục đúng secret cũ từ bản sao lưu. Nếu không được: sửa từng lịch và nhập lại credential |
| Menu Port Mirroring không hiện | Neutron chưa bật TaaS (`taas` / `tap-mirror`) | `openstack extension list --network \| grep -iE "taas\|tap"`; bật plugin TaaS qua Kolla |

## 10. Giới hạn và việc còn lại

* **backup-scheduler chưa HA (Phase B):**
  * State vẫn là `state.json` trên `10.0.29.5`.
  * Kế hoạch: chuyển state sang MariaDB (`skyline_scheduler`), chạy 3 bản trên controller, bầu leader bằng dòng lease trong DB. Chỉ leader chạy lịch và phục vụ API.
  * Thêm backend HAProxy nội bộ `10.0.29.10:8787`.
  * Đổi `UPSTREAM_SCHEDULER` trong audit-proxy.
* **Build vẫn phụ thuộc `10.0.29.5`:** node này chết thì không cập nhật được console, nhưng console đang chạy vẫn phục vụ bình thường.
* **Log container trên controller** chỉ ghi vào syslog cục bộ. Chưa xác nhận rsyslog controller có chuyển tiếp về OpenSearch như Deployment Node hay không.
* **audit-proxy chỉ thấy lưu lượng đi qua `/api/` của console.** Thao tác gọi thẳng endpoint OpenStack (CLI, Horizon) cần Keystone audit (CADF), chưa làm.
* **Backup scheduler dùng driver backup của cụm** (Ceph pool `backups`, cùng cụm HDD với volume). Muốn chọn đích khác (NFS/NetApp/TrueNAS) cần thêm một dịch vụ `cinder-backup` thứ hai trong AZ riêng; chưa triển khai.
