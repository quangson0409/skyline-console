# Network Logs (Neutron packet logging): triển khai và vận hành

Tài liệu này hướng dẫn bật ghi log gói tin của security group (Neutron `logging`, backend ML2/OVN) trên cụm
Kolla-Ansible 22 và dùng trang **Network → Network Logs** của console để xem và xuất log.

Thiết kế: [docs/superpowers/specs/2026-12-04-security-group-logging-design.md](superpowers/specs/2026-12-04-security-group-logging-design.md).
Triển khai console và audit-proxy nói chung: [deploy/README.md](../deploy/README.md).

## 1. Tổng quan

```
VM ── OVN ACL (log=true) ──> ovn-controller.log trên compute (dòng acl_log, name="neutron-<log id>")
                                   │  fluentd (Kolla, input 10-openvswitch + filter 02-ovn-controller-utc)
                                   v
                           OpenSearch flog-*  (10.0.29.10:9200)
                                   │  audit-proxy  GET /audit-api/network-logs/<id>/entries  (chỉ admin)
                                   v
                 console: Network Logs → chi tiết → tab "Log Entries" (lọc, tra VM, xuất Excel)
```

- **Log object** (`/v2.0/log/logs`) chọn security group và loại sự kiện (`ALL` / `ACCEPT` / `DROP`). Neutron bật cờ
  log trên các ACL OVN tương ứng.
- **ovn-controller** trên compute đang chạy VM ghi mỗi gói thành một dòng `acl_log`.
- **Fluentd** của Kolla đẩy các dòng này lên OpenSearch trung tâm.
- **audit-proxy** tìm trong OpenSearch thay cho trình duyệt, vì OpenSearch trên lab không có xác thực và không mở
  CORS. Nó trả về các dòng đã tách thành từng trường.
- **Console** tra MAC của mỗi gói ra port Neutron, từ đó ra VM, router, DHCP hoặc metadata, kèm project và network.
  Console tra theo MAC chứ không theo IP, vì cùng một IP có thể nằm ở nhiều network.

## 2. Yêu cầu

- Kolla-Ansible 22, Neutron ML2/OVN, central logging đã bật (`enable_central_logging: "yes"`, OpenSearch sau VIP).
- Console và audit-proxy đã chạy theo [deploy/README.md](../deploy/README.md).
- Tài khoản có role `admin`. Policy mặc định của Neutron chỉ cho admin dùng API logging.

## 3. Triển khai trên lab

Chạy trên deployment node `10.0.29.5` trong thư mục `/etc/kolla`, với `source /opt/kolla-venv/bin/activate`.

### Bước 1: Bật plugin `log` của Neutron

1. Sao lưu cấu hình:
   ```bash
   cp /etc/kolla/globals.yml /etc/kolla/globals.yml.bak-$(date +%F)
   ```
2. Thêm vào `/etc/kolla/globals.yml`:
   ```yaml
   enable_neutron_packet_logging: "yes"
   ```
3. Thêm vào `/etc/kolla/config/neutron/ml2_conf.ini`. Nếu file đã có thì gộp vào, không ghi đè.
   ```ini
   [network_log]
   rate_limit = 100
   burst_limit = 25
   ```
   - Đây là số gói tối đa được log mỗi giây trên mỗi compute (OVN meter). Giá trị tối thiểu là 100 và 25.
   - Hướng dẫn của Neutron đặt section này trong `ml2_conf.ini`. Lab hiện để trong
     `/etc/kolla/config/neutron.conf` và vẫn có tác dụng, vì neutron-server đọc cả hai file.
4. Áp dụng:
   ```bash
   kolla-ansible reconfigure -i multinode -t neutron
   ```
   Lệnh này restart neutron-server trên 3 controller, API Neutron gián đoạn vài giây. Chọn lúc lab vắng.

Kiểm tra:
```bash
ssh 10.0.29.11 "grep service_plugins /etc/kolla/neutron-server/neutron.conf"   # có ",log"
openstack extension list --network -c Alias -f value | grep -x logging
openstack network loggable resources list                                     # có security_group
```

### Bước 2: Sửa giờ của log OVN trong fluentd

Kolla 22 đã có sẵn input đọc `ovn-controller.log` (`10-openvswitch`), nên **không** tạo thêm input nào cho file này.
Nếu tạo thêm, file sẽ bị đọc hai lần và log bị trùng.

Input có sẵn đọc giờ UTC của file (`...Z|`) như giờ địa phương, nên mọi dòng trên OpenSearch bị lùi 7 tiếng.
Để sửa:

1. Tạo `/etc/kolla/config/fluentd/filter/02-ovn-controller-utc.conf`:
   ```
   # ovn-controller.log is written in UTC, but Kolla's input parses the time as local time (+07:00).
   # Shift the event time back by the local UTC offset. Remove this filter if Kolla's input ever parses the "Z".
   <filter infra.ovn_controller>
     @type record_transformer
     enable_ruby true
     renew_time_key ovn_utc_time
     remove_keys ovn_utc_time
     <record>
       ovn_utc_time ${time.to_f + Time.at(time.to_f).utc_offset}
     </record>
   </filter>
   ```
2. Áp dụng. Trong Kolla 22, fluentd là role riêng nên phải dùng `-t fluentd`. `-t common` không đụng tới fluentd.
   ```bash
   kolla-ansible reconfigure -i multinode -t fluentd
   ```
   Lệnh này chỉ restart container fluentd, không ảnh hưởng VM hay API.

Kiểm tra trên một compute. Lệnh đầu phải in ra `2`: một dòng `path` và một dòng trong comment của filter.
```bash
grep -c ovn-controller.log /etc/kolla/fluentd/fluentd.conf
grep -c ovn_utc_time /etc/kolla/fluentd/fluentd.conf      # 3
```

### Bước 3: Cho audit-proxy biết địa chỉ OpenSearch

Trong `deploy/docker-compose.lab.yml`, service `audit-proxy`, mục `environment`:
```yaml
OPENSEARCH_URL: http://10.0.29.10:9200
```

Các biến tùy chọn:

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `OPENSEARCH_URL` | rỗng (endpoint trả 503) | địa chỉ OpenSearch |
| `OPENSEARCH_INDEX` | `flog-*` | index pattern log của Kolla |
| `OPENSEARCH_USER`, `OPENSEARCH_PASSWORD[_FILE]` | không có | basic auth, khi OpenSearch bật xác thực |

### Bước 4: Build và chạy lại console và audit-proxy

Từ máy có mã nguồn:
```bash
bash deploy/redeploy.sh console audit-proxy
```
Kết quả đúng: `console 200`, `audit-health {"status":"ok",...}`, `audit-proxy: healthy`. Sau đó nhấn Ctrl+F5 trên
trình duyệt.

## 4. Kiểm tra sau triển khai (test case)

1. Tạo một VM với security group chỉ mở SSH.
2. Vào **Network → Network Logs → Create**:
   - Chọn project của VM và security group đó.
   - Chọn Event `DROP` hoặc `ALL`.
   - Để Enabled bật.
3. Kiểm tra meter của OVN:
   ```bash
   ssh 10.0.29.11 "docker exec ovn_northd ovn-nbctl list meter-band"   # rate: 100, burst_size: 25
   ```
4. Từ một máy khác, `curl` cổng 80 của VM (bị chặn) và SSH vào VM (được phép):
   ```bash
   curl -m 3 http://<FIP>/ ; nc -zv -w3 <FIP> 22
   ```
5. Trong vòng một phút, trên compute đang chạy VM:
   ```bash
   grep acl_log /var/log/kolla/openvswitch/ovn-controller.log | grep <fixed IP của VM> | tail
   ```
   Kết quả đúng:
   - Có dòng `verdict=drop ... tp_dst=80,tcp_flags=syn`. Mỗi lần `curl` ra khoảng 3 dòng, do SYN được gửi lại.
   - Không có dòng `drop` cho cổng 22.
6. Mở chi tiết log object, tab **Log Entries**, lọc IP bằng fixed IP của VM (FIP đã được NAT nên log ghi fixed IP).
   Kết quả đúng: các dòng ở bước 5 hiện ra, đúng giờ Việt Nam, và cột Destination ghi `Instance <tên VM>`.
7. Gọi API mà không có token thì phải nhận `401`:
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" \
     http://10.0.29.5:8080/audit-api/network-logs/<log id>/entries
   ```
8. Disable log object rồi lặp lại bước 4. Kết quả đúng: không có dòng mới, **nếu** không còn log object nào khác
   đang bật (xem mục 6).

## 5. Sử dụng trang Log Entries

- **Lọc:** verdict (`allow` / `drop`), chiều (Ingress = vào VM, Egress = ra khỏi VM), IP (nguồn hoặc đích), port
  (nguồn hoặc đích), khoảng thời gian. Bấm **Search** để áp dụng bộ lọc.
- **Cột Source / Destination:** dòng nhỏ dưới IP cho biết IP đó thuộc về đâu:
  - `Instance <tên> · <project> · <network>`: VM, bấm vào để mở trang VM.
  - `qua Router <tên>`: gói đi qua router. IP thật ở ngoài subnet, ví dụ Internet hoặc máy chủ NTP.
  - `Network Metadata` / `Network DHCP`, `Load Balancer`, `Port <tên>`: các port không phải VM.
  - `Ngoài cloud hoặc không xác định`: không có port Neutron nào khớp. Ví dụ multicast `224.0.0.18` (VRRP) hoặc máy
    ngoài OpenStack.
- **Xuất Excel:** nút **Export to Excel** xuất mọi dòng khớp bộ lọc đang áp dụng ra file `.csv`. File có BOM UTF-8
  và dòng `sep=,`, nên Excel mở thẳng ra đúng cột.
  - IP, port, chủ sở hữu, project và MAC nằm ở các cột riêng, nên lọc và sắp xếp được trong Excel.
  - Mỗi lần xuất tối đa 20000 dòng, mới nhất trước. Muốn lấy nhiều hơn thì thu hẹp khoảng thời gian rồi xuất nhiều lần.
- **Tự làm mới** mỗi 10 giây; **Load more** tải tiếp 100 dòng cũ hơn.

## 6. Giới hạn cần biết (ML2/OVN)

- **Log DROP ghi gói bị chặn của mọi security group.** OVN dùng một ACL chung để drop traffic của tất cả SG. Vì vậy
  mỗi log object đang bật với event `DROP` hoặc `ALL` đều ghi cả gói bị chặn của các SG khác. Lọc theo IP để theo
  dõi một VM.
- **Không log theo port.** `target_id` không có tác dụng trên OVN. Chỉ log theo security group.
- **Không đủ mọi gói.** Mỗi compute ghi tối đa 100 gói/giây (burst 25). Vượt mức thì bỏ.
- **Lịch sử có hạn.** Chỉ có log từ lúc log object được bật, và giới hạn bởi thời gian OpenSearch giữ log. Lab đặt
  `opensearch_soft_retention_period_days: 7` và `opensearch_hard_retention_period_days: 8`. Tăng hai biến này thì
  tốn thêm ổ đĩa của controller.
- **Trong log chỉ có ID của log object** (`name="neutron-<id>"`), không có tên.

## 7. Xử lý sự cố

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Menu Network Logs không hiện | Neutron chưa có extension `logging` | Làm lại Bước 1, kiểm tra bằng `openstack extension list --network` |
| Tab báo "Log entries are not available" | audit-proxy không chạy, hoặc chưa đặt `OPENSEARCH_URL` (503), hoặc OpenSearch lỗi (502) | `docker logs skyline-console-audit-proxy-1 \| grep "network log"`; `curl http://10.0.29.10:9200/_cat/health` |
| Tab trống nhưng `ovn-controller.log` có dòng | Fluentd chưa đẩy log, hoặc giờ bị lùi 7 tiếng nên dòng nằm ngoài khoảng đang xem | Kiểm tra Bước 2; bỏ khoảng thời gian rồi Search lại |
| Giờ trên tab sớm hơn thực tế 7 tiếng | Thiếu filter `02-ovn-controller-utc.conf` | Làm Bước 2. Các dòng đã ghi trước đó vẫn bị lệch |
| `ovn-controller.log` không có dòng `acl_log` nào | Log object đang disabled, hoặc VM không dùng SG được log (với event `ACCEPT`) | Kiểm tra log object; `ovn-nbctl list meter-band` phải có band 100/25 |
| Nhiều dòng drop `10.0.26.55 → 224.0.0.18` mỗi giây | Một máy ngoài OpenStack chạy keepalived (VRRP, `vrid 51`) trên cùng L2 với `lb-mgmt-net`; SG của amphora drop multicast | Không hại. Xử lý tận gốc: tách VLAN hoặc đổi interface của keepalived trên máy đó. Không mở protocol 112 trong SG chỉ để hết log |
| Danh sách SG ở trang chi tiết lỗi 400 | Console cũ gửi `all_projects` cho Neutron | Cập nhật console bản mới |

## 8. Gỡ bỏ / rollback

1. Xóa hoặc disable mọi log object, trên console hoặc bằng `openstack network log delete <id>`.
2. Trong `globals.yml`, đặt `enable_neutron_packet_logging: "no"`, rồi chạy
   `kolla-ansible reconfigure -i multinode -t neutron`.
3. Xóa `/etc/kolla/config/fluentd/filter/02-ovn-controller-utc.conf`, rồi chạy
   `kolla-ansible reconfigure -i multinode -t fluentd`.
4. Bỏ `OPENSEARCH_URL` khỏi compose, rồi chạy `bash deploy/redeploy.sh audit-proxy`. Tab Log Entries sẽ báo không
   khả dụng.
