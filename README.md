# Đua Xe Đồ Chơi 🏎️

Game đua xe F1 vui nhộn với các tay đua thú chibi đầu to, chạy trên trình duyệt (PC và điện thoại). Đua với 3 xe bot, có âm thanh động cơ 3D. Viết bằng Three.js + TypeScript + Vite.

## Chạy

```bash
npm install
npm run dev
```

Lệnh này chạy cùng lúc **web** (Vite, cổng 5173) và **server multiplayer** (cổng 2567). Mở địa chỉ Vite in ra:

- **PC:** `http://localhost:5173`
- **Điện thoại (cùng Wi-Fi):** địa chỉ `Network:`, ví dụ `http://192.168.1.10:5173`
- **Bot tự lái (để test):** thêm `?bot` vào URL

### Chơi online

1. Nhập tên, chọn tay đua, bấm **TẠO PHÒNG** để nhận mã 4 số.
2. Bấm **📋 Mời bạn** để gửi link (`...?room=1234`), hoặc đọc mã cho bạn nhập rồi bấm **VÀO**.
3. Chủ phòng 👑 bấm **BẮT ĐẦU ĐUA**. Tối đa 8 người mỗi phòng.

### Không tạo được phòng?

Menu có dòng trạng thái server: 🟢 là sẵn sàng, 🔴 là chưa có server game.

- Phải chạy **`npm run dev`** (lệnh này bật cả web lẫn server game). Chỉ chạy `vite`, mở bằng Live Server của VS Code, hoặc bấm đúp `index.html` thì **không có server game**.
- Nếu bạn mở trang bằng cách khác (Live Server...), hãy chạy thêm server game: `npm start` (cổng 2567). Game sẽ tự nối thẳng tới cổng này.
- Điện thoại: mở địa chỉ `Network:` của Vite (ví dụ `http://192.168.1.9:5173`), không phải `localhost`. Nếu vẫn không vào được, cho phép Node.js qua Windows Firewall.

### Chạy thật (deploy)

```bash
npm run build
npm start          # một server duy nhất phục vụ cả game lẫn multiplayer, cổng 2567 (đổi bằng biến PORT)
```

Đưa lên VPS hoặc dịch vụ hỗ trợ Node.js + WebSocket (Render, Railway, Fly.io...). Nếu chạy sau HTTPS, client tự dùng `wss://`.

**Render (miễn phí):** repo đã có sẵn `render.yaml`. Vào [dashboard.render.com](https://dashboard.render.com) → **New → Blueprint** → chọn repo này → **Apply**. Render tự build bằng `Dockerfile` và cho địa chỉ dạng `https://duaxe-xxxx.onrender.com`. Mỗi lần push lên `main` sẽ tự deploy lại. Gói free ngủ sau 15 phút không có ai truy cập, lần mở đầu tiên phải chờ khoảng 30-60 giây.

## Điều khiển

| | PC | Điện thoại |
|---|---|---|
| Lái | ← → / A D | 2 nút ◀ ▶ bên trái (trượt ngón tay qua lại được) |
| Ga | ↑ / W | Nút ▲ GA bên phải. **Giữ 1 giây = khoá ga** 🔒 (thả tay xe vẫn chạy), chạm lại nút GA hoặc bấm ▼ LÙI để bỏ khoá |
| Phanh / lùi | ↓ / S | Nút ▼ LÙI bên phải (đang chạy = phanh, đứng yên = lùi) |
| Drift | Space / Shift | Nút DRIFT |
| Dùng vật phẩm | E / Enter | Ô vật phẩm tròn (trên nút LÙI) |
| Bấm còi | H | Nút 📯 |
| Emoji | 1 – 6 | Nút 😀 |
| Tắt/bật tiếng | M | Nút 🔊 |

**Drift:** giữ drift khi đang cua. Tia lửa đổi màu xanh → cam → tím; nhả ra để tăng tốc (cấp càng cao càng lâu).

## Map đua

| | Map | Đặc điểm |
|---|---|---|
| 🌳 | Đồng Cỏ Đồ Chơi | 2 đoạn thẳng dài, chicane, đoạn lượn sóng |
| ❄️ | Núi Tuyết | Đoạn thẳng xuất phát dài ~210, **mặt băng trơn trượt** (xe mất độ bám, tăng tốc chậm), tuyết rơi |

Thêm map mới: thêm một mục vào `TRACKS` trong `src/track.ts` và id vào `TRACK_IDS` trong `src/net/protocol.ts`. Test nhanh: `?bot&map=snow`.

**Va chạm (truyền đà):** xe lao vào mất đà và chỉ nảy lại nhẹ; xe bị đâm nhận lực, văng đi (đua ~12 m, Húc nhau ~16 m) và mất lái một chút (xoay đầu, sao 💫). Hai xe đâm trực diện thì cả hai bật ra. Khiên 🛡️ chống mất lái. Online: máy người đâm gửi lực qua server cho máy người bị đâm, nên ai bị đâm cũng văng đúng trên máy của mình.

## Chế độ chơi

Chọn ở menu (chơi đơn) hoặc trong phòng chờ (chủ phòng 👑 chọn cho cả phòng).

| | Chế độ | Luật |
|---|---|---|
| 🏁 | Đua xe | 3 vòng, ai về đích trước thắng |
| 🤼 | Húc nhau | Đấu trường tròn trên mặt nước. Húc đối thủ rơi xuống, mỗi người 3 mạng. Sau 35 giây sàn thu nhỏ dần. Không có hộp quà, chỉ dùng kỹ năng. Người trụ lại cuối cùng thắng. Ai chạm vào xe đối thủ lần cuối (trong vòng 4 giây trước khi xe đó rơi) được tính 1 lần hạ gục 💥, hiện trên màn hình và bảng kết quả |
| 💣 | Bom chuyền tay | Người cầm bom (chạy nhanh hơn 18%) đâm vào ai thì bom chuyển sang người đó. Bom nổ trong tay ai thì người đó bị loại. Khiên 🛡️ chặn được bom |

Test nhanh: `?bot&mode=sumo` hoặc `?bot&mode=bomb`.

## Vật phẩm

Chạy qua **hộp quà ?** (ở các khúc cua) để nhận ngẫu nhiên 1 vật phẩm. Trên **2 đoạn thẳng dài** có **trạm vật phẩm**: đường chia 4 làn, mỗi làn bày sẵn 1 món, lái vào làn có món mình muốn để lấy. Bộ vật phẩm đổi theo từng vòng. **Cơ chế bắt kịp:** người dẫn đầu chủ yếu nhận đồ phòng thủ, người đứng cuối nhận đồ mạnh.

| | Vật phẩm | Tác dụng |
|---|---|---|
| 🚀 | Tên lửa | Tăng tốc 1.6 giây |
| 🍌 | Vỏ chuối | Thả phía sau, ai cán phải sẽ xoay vòng |
| 🧲 | Nam châm | Hút xe ngay phía trước chậm lại, mình được đẩy tới |
| 🎈 | Bong bóng | Nhốt xe dẫn đầu, nhấc lên không trung 2 giây |
| 🔄 | Đảo lái | Mọi xe phía trước bị đảo trái ↔ phải 4 giây |
| 🐔 | Biến gà | Biến xe phía trước thành gà chạy chậm 5 giây |
| 🛡️ | Khiên | Chặn 1 lần bị tấn công trong 8 giây |

## Cấu trúc

- `src/main.ts`: vòng lặp game, camera, luật đua (đếm vòng, về đích), HUD, minimap
- `src/car.ts`: vật lý xe kiểu arcade + drift/boost, mô hình xe. **Thông số cảm giác lái ở đầu file.**
- `src/track.ts`: các map đua (`TRACKS`): tim đường, trạm vật phẩm, hộp quà, mặt băng, cảnh quan
- `src/input.ts`: bàn phím + cảm ứng
- `src/ai.ts`: bot lái tự động (phanh trước cua, drift, tự thoát kẹt)
- `src/characters.ts`: 6 tay đua thú chibi (thêm nhân vật = thêm một dòng cấu hình)
- `src/audio.ts`: âm thanh tổng hợp bằng Web Audio: động cơ có sang số, rít lốp, va chạm, Doppler; tiếng xe khác là âm thanh 3D, nghe rõ khi ở gần (`HEAR_NEAR`/`HEAR_FAR`)
- `src/arena.ts`: đấu trường cho chế độ Húc nhau và Bom (sàn thu nhỏ, tường, cột)
- `src/items.ts`: vật phẩm, tỉ lệ ra đồ theo thứ hạng (`WEIGHTS`), hộp quà, vỏ chuối
- `src/effects.ts`: hạt tia lửa / khói / bụi
- `src/net/protocol.ts`: giao thức tin nhắn dùng chung client ↔ server
- `src/net/client.ts`: kết nối WebSocket phía trình duyệt
- `server/index.ts`: server phòng chơi (mã phòng, đếm ngược, chuyển tiếp vị trí xe, kết quả) + phục vụ file web

**Cách đồng bộ:** mỗi máy tự mô phỏng xe của mình (lái không bị trễ) và gửi vị trí 20 lần/giây. Xe người khác được hiển thị trễ 100 ms và nội suy cho mượt. Va chạm với xe người khác chỉ đẩy xe của mình.

Vật lý chạy bước cố định 1/120 giây và bản đồ sinh bằng seed. Hai điều này để chuẩn bị cho multiplayer.

## Bước tiếp theo

1. Thêm đường đua / đấu trường mới
2. Thêm đường đua, còi xe, nhạc nền
3. Bot lấp chỗ trống trong phòng online, chat nhanh bằng emoji
