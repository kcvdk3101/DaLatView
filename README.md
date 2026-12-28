<div align="center">

# 🌲 Đà Lạt 3D — Sa Bàn Du Lịch Xe Máy Từ Greenview Hotel

**Mô phỏng địa hình TP. Đà Lạt tương tác 3D bằng Three.js, tự động lập lộ trình 3 Ngày 2 Đêm & 4 hướng Đông – Tây – Nam – Bắc chia buổi Sáng · Trưa · Chiều · Tối**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-10b981?style=for-the-badge&logo=githubpages&logoColor=white)](https://kcvdk3101.github.io/DaLatView/)
[![Three.js](https://img.shields.io/badge/Three.js-0.170-000000?style=for-the-badge&logo=three.js&logoColor=white)](https://threejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-11%2F11%20passed-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)](https://vitest.dev/)

[**🚀 Mở Sa Bàn Trực Tiếp**](https://kcvdk3101.github.io/DaLatView/) · [**🗺 Lộ Trình 3N2Đ**](#-lịch-trình-3-ngày-2-đêm) · [**🔑 Kết Nối ORS An Toàn**](#-kết-nối-openrouteservice-an-toàn--tiết-kiệm) · [**💻 Chạy Local**](#-cài-đặt--chạy-local)

<br />

![Sa bàn 3D Đà Lạt — Lộ trình xe máy Ngày 1 từ Greenview Hotel (56 Khe Sanh)](docs/preview-desktop.png)

</div>

---

## ✨ Tính năng nổi bật

| Tính năng | Mô tả chi tiết |
| :--- | :--- |
| **⛰ Sa bàn 3D xoay & lật 180°** | Địa hình Đà Lạt `216×216` dựng theo cao độ đồi dốc thực tế quanh Hồ Xuân Hương, Hồ Tuyền Lâm, Hồ Than Thở, kèm phố xá và mô hình địa danh riêng. Xoay tự do, chuyển góc **2D / 3D**, hoặc **lật 180°** xem mặt sau bản vẽ & mặt cắt cao độ. |
| **📱 Tối ưu Mobile · Tablet · Desktop** | Giao diện **Bottom Sheet** mượt mà trên điện thoại (`✕ Đóng`, `⤢ Mở rộng`, vuốt xuống để thu gọn), thanh tab dưới đáy, cụm nút zoom `＋ / －` và xoay góc thuận ngón cái khi đi phượt trên Đà Lạt. |
| **🌅 4 chế độ ánh sáng phố núi** | Chuyển nhanh giữa **Sương sớm** (`🌅`), **Ban ngày** (`☀️`), **Hoàng hôn** (`🌇`) và **Ban đêm** (`🌙`) với ánh đèn phố ấm áp. |
| **🛵 7 lộ trình xe máy có sẵn** | 3 ngày **3N2Đ** bao phủ trọn bộ 15 điểm + 4 vòng **Hướng Đông / Tây / Nam / Bắc**, tất cả cố định xuất phát và khứ hồi về **Greenview Hotel (56 Khe Sanh)**, chia rõ **Sáng · Trưa · Chiều · Tối** xen kẽ **Đi ↔ Ăn ↔ Uống**. |
| **▶ Bay mô phỏng 3D & Mặt cắt dốc** | Camera bay dọc theo lộ trình thực tế (`1x / 1.5x / 2x`, tạm dừng/tiếp tục), kèm biểu đồ mặt cắt độ cao mét có hover đồng bộ điểm sáng trên sa bàn. |
| **🧭 Định tuyến thực né 100% mặt hồ** | Tích hợp **OpenRouteService (HeiGIT)** + fallback **OSRM** + **Đồ thị đường bộ Đà Lạt offline** — đảm bảo mọi tuyến đường bám sát bờ đất khô, không bao giờ cắt ngang nước (đã kiểm thử **240/240** cặp điểm). |
| **✨ Tối ưu vòng xe & Xuất lịch trình** | Thuật toán Nearest-Neighbor + 2-Opt giữ nguyên điểm gốc khách sạn, lưu URL chia sẻ (`#preset=...`), sao chép Markdown, tải file cẩm nang `.md` và mở trực tiếp chỉ đường nhiều điểm trên **Google Maps**. |

---

## 📍 Danh sách địa điểm (Greenview Hotel + 15 điểm chọn lọc)

> Toàn bộ lộ trình được neo cố định tại **🏨 Greenview Hotel — 56 Khe Sanh, Phường 10, TP. Đà Lạt** (điểm xuất phát & quay về nghỉ mỗi tối).

### 📸 Địa điểm đi (7)
| Địa điểm | Địa chỉ | Hướng | Gợi ý buổi |
| :--- | :--- | :---: | :---: |
| **Tường Hoa (Hẻm 63 Đống Đa)** | Hẻm 63 Đống Đa, Phường 3 | Nam | Sáng |
| **Dinh I Bảo Đại** | 01 Trần Quang Diệu, Phường 10 | Đông | Trưa |
| **Dinh III Bảo Đại** | 01 Triệu Việt Vương, Phường 4 | Tây | Chiều |
| **Hồ Xuân Hương** | Đường Trần Quốc Toản, Phường 1 | Trung tâm | Sáng / Chiều |
| **Hồ Tuyền Lâm** | Bến thuyền bờ Đông, P.3 – P.4 | Nam | Chiều |
| **Tháp Truyền Hình Đà Lạt** | Đồi Robin, Đường Đống Đa, P.3 | Nam | Sáng |
| **A Little Đà Lạt** | 38 Nguyễn Văn Trỗi, Phường 1 | Tây | Chiều |

### 🍜 Địa điểm ăn (4)
| Quán ăn | Địa chỉ | Hướng | Gợi ý buổi |
| :--- | :--- | :---: | :---: |
| **Bánh Căn 41 Yết Kiêu** | 41 Yết Kiêu, Phường 5 | Tây | Sáng / Trưa sớm |
| **Bánh Mì Xíu Mại Ri 79** | 02 Thông Thiên Học, Phường 2 | Bắc | Sáng |
| **Bánh Ướt Lòng Gà Hà Phương** | Lô F5 Đặng Thùy Trâm | Bắc | Trưa |
| **Sữa Kem Brazil** | 09 Khu Hòa Bình, Phường 1 | Trung tâm | Tối |

### ☕ Địa điểm uống (4)
| Quán cà phê | Địa chỉ | Hướng | Gợi ý buổi |
| :--- | :--- | :---: | :---: |
| **Tiệm Cà Phê Túi Mơ To** | 31 Phan Sào Nam, Phường 11 | Đông | Chiều |
| **Tiệm Cà Phê Cheo Veooo** | 116 Hùng Vương (Hẻm Dã Chiến), P.11 | Đông | Hoàng hôn |
| **In The Forest** | 31D Khe Sanh, Phường 10 | Đông | Sáng |
| **Đông Cafe** | 08 Yên Thế, Phường 10 | Nam | Tối |

---

## 🗺 Lịch trình 3 Ngày 2 Đêm

Tất cả bắt đầu từ **07:30** tại **Greenview Hotel (56 Khe Sanh)** bằng xe máy và quay về khách sạn nghỉ mỗi tối:

- **Ngày 1 · Hồ & Hướng Đông**: `Hồ Xuân Hương` → `Ri 79` → `Dinh I` → `Hà Phương` → `Túi Mơ To` → `Cheo Veooo` → `Sữa Kem Brazil`
- **Ngày 2 · Hướng Nam & Tây**: `In The Forest` → `Tháp Truyền Hình` → `Tường Hoa Đống Đa` → `Bánh căn 41 Yết Kiêu` → `Hồ Tuyền Lâm` → `Dinh III` → `Đông Cafe`
- **Ngày 3 · Trung tâm & Thong thả**: `Hồ Xuân Hương` → `Ri 79` → `Hà Phương` → `A Little Đà Lạt` → `In The Forest` → `Sữa Kem Brazil`

Ngoài ra, thanh chọn nhanh trên cùng còn có **4 vòng hướng riêng biệt**: **Đông** · **Tây** · **Nam** · **Bắc** để bạn linh hoạt đổi kế hoạch theo thời tiết Đà Lạt.

---

## 🧠 Kiến trúc định tuyến 3 tầng & Tiết kiệm quota ORS

Ứng dụng sử dụng cơ chế định tuyến ưu tiên cache bền vững giúp **không tốn thừa API request** và hoạt động mượt ngay cả khi mất sóng đèo:

```mermaid
flowchart LR
    U["Chọn preset / Đổi điểm"] --> D["Debounce 550ms"]
    D --> C{"Có sẵn trong localStorage?"}
    C -- "Có (0 lượt gọi)" --> R["Vẽ tuyến 3D né hồ"]
    C -- "Chưa có" --> L{"Đang bật khóa tiết kiệm?"}
    L -- "Không & có ORS Key" --> O["1 request POST gom cả tuyến\napi.heigit.org/openrouteservice/v2"]
    O -- "Thành công" --> S["Ép bờ khô + Lưu vĩnh viễn\nĐồng bộ x-ratelimit-*"]
    O -- "Lỗi / Khóa / Chưa có key" --> F["Fallback: OSRM → Đồ thị\nđường bộ Đà Lạt offline"]
    L -- "Có (0 lượt gọi ORS)" --> F
    S --> R
    F --> R
```

- **Gom cả tuyến thành 1 request `POST`** (multi-waypoint GeoJSON) thay vì gọi lẻ từng chặng.
- **Dùng chung cache cho `🛵 Xe máy` ↔ `🚗 Ô tô`** (`fromId->toId`) — chuyển phương tiện tốn **0 lượt**.
- **Lưu vĩnh viễn trong `localStorage`** (`dalat_ors_route_cache_v3`) — tắt tab hay tải lại trang trên điện thoại tốn **0 lượt**.
- **Nút `🔒 Khóa tiết kiệm`** trong modal **`🔑 Quản lý ORS`** — khóa cứng **0 lượt gọi mới** khi đã tải đủ các tuyến cần đi.
- **Ngắt mạch lỗi tự động** khi gặp `401 / 403 / 429` hoặc lỗi mạng/CORS.

---

## 🔑 Kết nối OpenRouteService (An toàn & Miễn phí)

> **Lưu ý bảo mật:** Repo này **không chứa bất kỳ API key nào**. Bản triển khai trên GitHub Pages hoạt động ngay với tuyến OSRM / đồ thị Đà Lạt offline mà không cần key.

Nếu muốn độ chính xác tuyến đường tối đa từ **OpenRouteService** (miễn phí **2.000 lượt/ngày**, không cần thẻ tín dụng):

1. Tạo API key miễn phí tại [account.heigit.org](https://account.heigit.org).
2. Mở ứng dụng → bấm nút **`🔑 Kết nối ORS`** ở góc phải → dán key vào ô nhập → bấm **`Lưu & Tải tuyến ORS`**.
   - Key **chỉ lưu cục bộ trong `localStorage` trình duyệt của bạn** (không gửi đi bất kỳ server trung gian nào ngoài `api.heigit.org`).
   - Sau khi đã xem các tuyến cần thiết (`Ngày 1`, `Ngày 2`, `Ngày 3`...), bật **`🔒 Khóa tiết kiệm`** để dùng offline.
3. Khi chạy local, bạn cũng có thể copy `.env.example` thành `.env` (file `.env` đã nằm trong `.gitignore`) và điền `VITE_ORS_API_KEY=...`.

---

## 💻 Cài đặt & Chạy local

```bash
# 1. Clone repo
git clone https://github.com/kcvdk3101/DaLatView.git
cd DaLatView

# 2. Cài dependencies
npm install

# 3. Chạy dev server (http://127.0.0.1:5173)
npm run dev

# 4. Chạy bộ kiểm thử tự động (11/11 tests)
npm test

# 5. Build bản production
npm run build
```

### Phím tắt nhanh (Desktop)
| Phím | Chức năng |
| :---: | :--- |
| `R` | Đưa camera về góc toàn cảnh |
| `F` | Lật sa bàn 180° (mặt địa hình 3D ↔ mặt sau bản vẽ) |
| `2` / `3` | Chuyển nhanh góc nhìn 2D / 3D |
| `Esc` | Đóng thẻ chi tiết địa điểm |

---

## 🗂 Cấu trúc dự án

```text
DaLatView/
├── .github/workflows/deploy.yml   # Tự động test, build & deploy lên GitHub Pages
├── docs/preview-desktop.png       # Ảnh chụp giao diện thực tế
├── index.html                     # Entry HTML tối ưu viewport mobile/tablet
├── vite.config.ts                 # Cấu hình Vite & base path cho GitHub Pages
└── src/
    ├── main.ts                    # Điều phối state, URL hash, debounce prefetch
    ├── types.ts                   # Định nghĩa kiểu dữ liệu địa điểm & lộ trình
    ├── data/dalatGeodata.ts       # 16 điểm tọa độ, hồ, đường, 7 lộ trình mẫu
    ├── engine/                    # Three.js scene, địa hình, hồ/đường, landmark, tour 3D
    ├── roadmap/
    │   ├── dalatStreetGraph.ts    # Đồ thị đường bộ Đà Lạt offline né 100% mặt hồ
    │   ├── liveRoutingService.ts  # HeiGIT ORS batching + OSRM fallback + cache vĩnh viễn
    │   ├── roadmapLogic.ts        # Tính km/giờ/dốc, tối ưu 2-Opt, xuất Markdown
    │   └── __tests__/             # Vitest unit tests (11/11 passed)
    ├── ui/AppUI.ts                # Giao diện responsive Desktop / Tablet / Mobile & modal ORS
    └── styles/main.css            # Glassmorphism & responsive Bottom Sheet styling
```

---

<div align="center">

Chúc bạn có chuyến vi vu Đà Lạt thật vui và an toàn từ **56 Khe Sanh**! 🛵☁️🌸

</div>
