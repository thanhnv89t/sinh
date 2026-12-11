/**
 * Liệt kê ảnh trong thư mục Google Drive cho trang tra cứu lô đất (index.html).
 *
 * Cài một lần:
 * 1. Vào https://script.google.com → Dự án mới → xóa code mẫu, dán toàn bộ file này → Lưu.
 * 2. Triển khai → Tùy chọn triển khai mới → bánh răng → Ứng dụng web.
 *    Thực thi với tư cách: Tôi. Người có quyền truy cập: Bất kỳ ai. → Triển khai → Cấp quyền truy cập.
 *    (Google báo "chưa xác minh" thì bấm Nâng cao → Đi tới dự án.)
 * 3. Sao chép URL ứng dụng web (đuôi /exec), dán vào DRIVE_SCRIPT_URL ở đầu file app.js.
 *
 * Chỉ trả ảnh của thư mục đang chia sẻ "Bất kỳ ai có đường liên kết", nên thư mục riêng tư không bị lộ.
 * Sửa file này thì phải Triển khai → Quản lý triển khai → Phiên bản mới thì mới có hiệu lực.
 */
function doGet(e) {
  var p = e.parameter, out = {};
  String(p.ids || '').split(',').slice(0, 10).forEach(function (id) {
    if (!/^[\w-]{20,}$/.test(id)) return;
    try {
      var folder = DriveApp.getFolderById(id), access = folder.getSharingAccess();
      if (access !== DriveApp.Access.ANYONE && access !== DriveApp.Access.ANYONE_WITH_LINK) return;
      var files = [], it = folder.getFiles();
      while (it.hasNext() && files.length < 50) {
        var f = it.next();
        if (f.getMimeType().indexOf('image/') === 0) files.push({ id: f.getId(), name: f.getName() });
      }
      out[id] = files.sort(function (a, b) { return a.name.localeCompare(b.name); });
    } catch (err) { /* thư mục không tồn tại hoặc không có quyền: bỏ qua */ }
  });
  var json = JSON.stringify(out);
  // JSONP để trang chạy được cả khi mở file trực tiếp; chỉ nhận tên callback chữ/số để không bị chèn mã.
  if (/^[\w$]+$/.test(p.callback || '')) {
    return ContentService.createTextOutput(p.callback + '(' + json + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
