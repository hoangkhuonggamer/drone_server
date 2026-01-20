const io = require("socket.io")(3000, {
    cors: { origin: "*" }
});
const fs = require("fs");

console.log("🚀 Server Drone đang chạy tại cổng 3000...");

const USERS_FILE = "users.json";
const HISTORY_FILE = "history.json";
let droneFleet = {}; 

// --- HÀM HỖ TRỢ ĐỌC/GHI FILE ---
const readJsonFile = (filePath, defaultValue = []) => {
    try {
        if (!fs.existsSync(filePath)) {
            fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2));
            return defaultValue;
        }
        const data = fs.readFileSync(filePath, 'utf8').trim();
        return data ? JSON.parse(data) : defaultValue;
    } catch (err) {
        console.error(`⚠️ Lỗi đọc file ${filePath}:`, err);
        return defaultValue;
    }
};

const saveJsonFile = (filePath, data) => {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    } catch (err) {
        console.error(`⚠️ Lỗi ghi file ${filePath}:`, err);
    }
};

io.on("connection", (socket) => {
    console.log("⚓ Kết nối mới:", socket.id);

    // --- 1. HỆ THỐNG ĐĂNG NHẬP & NGƯỜI DÙNG ---
    socket.on("login", (data) => {
        const users = readJsonFile(USERS_FILE, [{username:"admin",password:"123",role:"admin"}]);
        const user = users.find(u => u.username === data.username && u.password === data.password);
        if (user) socket.emit("login_success", user);
        else socket.emit("login_error", "Sai tài khoản hoặc mật khẩu!");
    });

    socket.on("get_all_users", () => {
        socket.emit("users_list", readJsonFile(USERS_FILE));
    });

    socket.on("create_user", (newUser) => {
        let users = readJsonFile(USERS_FILE);
        if (users.find(u => u.username === newUser.username)) {
            socket.emit("create_user_error", "Tên đăng nhập đã tồn tại!");
            return;
        }
        users.push(newUser);
        saveJsonFile(USERS_FILE, users);
        io.emit("users_list", users); 
        socket.emit("create_user_success", "Tạo người dùng thành công!");
    });

    socket.on("delete_user", (username) => {
        let users = readJsonFile(USERS_FILE);
        users = users.filter(u => u.username !== username);
        saveJsonFile(USERS_FILE, users);
        io.emit("users_list", users);
    });

    // --- 2. ĐIỀU KHIỂN DRONE THỜI GIAN THỰC ---
    socket.emit("update_ui", droneFleet);

    socket.on("register_drone", (data) => {
        const id = data.id.toString();
        droneFleet[id] = {
            id: id,
            lat: parseFloat(data.lat),
            lng: parseFloat(data.lng),
            targetLat: parseFloat(data.lat),
            targetLng: parseFloat(data.lng),
            speed: 0.0008,
            heading: 0,
            isFlying: false,
            status: "Đợi xác nhận",
            startTime: new Date().toLocaleTimeString('vi-VN')
        };
        io.emit("update_ui", droneFleet);
    });

    socket.on("set_target", (data) => {
        const id = data.id.toString();
        if (droneFleet[id]) {
            droneFleet[id].targetLat = parseFloat(data.targetLat);
            droneFleet[id].targetLng = parseFloat(data.targetLng);
            droneFleet[id].isFlying = true;
            droneFleet[id].status = "Đang bay";
            io.emit("update_ui", droneFleet);
        }
    });

    // --- 3. QUẢN LÝ LỊCH SỬ (HISTORY) ---
    
    // Lưu lịch sử khi Drone hoàn thành nhiệm vụ
    socket.on("confirm_and_save_history", (data) => {
        const id = data.id.toString();
        if (droneFleet[id]) {
            const history = readJsonFile(HISTORY_FILE);
            const newLog = {
                logId: Date.now(), // ID duy nhất để xóa
                id: id,
                date: new Date().toLocaleDateString('vi-VN'),
                startTime: droneFleet[id].startTime,
                endTime: new Date().toLocaleTimeString('vi-VN'),
                path: data.path || []
            };
            history.push(newLog);
            saveJsonFile(HISTORY_FILE, history);

            delete droneFleet[id]; // Xóa drone khỏi danh sách đang bay
            io.emit("update_ui", droneFleet);
            io.emit("history_data", history); // Cập nhật cho trang lịch sử
        }
    });

    // Lấy danh sách lịch sử
    socket.on("get_history", () => {
        socket.emit("history_data", readJsonFile(HISTORY_FILE));
    });

    // Xóa từng Drone trong lịch sử theo logId
    socket.on("delete_history", (logId) => {
        let history = readJsonFile(HISTORY_FILE);
        history = history.filter(item => item.logId.toString() !== logId.toString());
        saveJsonFile(HISTORY_FILE, history);
        console.log(`🗑️ Đã xóa bản ghi: ${logId}`);
        io.emit("history_data", history); 
    });

    // Xóa TOÀN BỘ lịch sử
    socket.on("delete_all_history", () => {
        const emptyHistory = [];
        saveJsonFile(HISTORY_FILE, emptyHistory);
        console.log(`🔥 Đã xóa toàn bộ lịch sử`);
        io.emit("history_data", emptyHistory);
    });

    socket.on("disconnect", () => {
        console.log("🔌 Một kết nối đã đóng:", socket.id);
    });
});

// --- SIMULATION LOOP (Cập nhật vị trí Drone mỗi 100ms) ---
setInterval(() => {
    let changed = false;
    Object.keys(droneFleet).forEach(id => {
        let d = droneFleet[id];
        if (d.isFlying) {
            const dLat = d.targetLat - d.lat;
            const dLng = d.targetLng - d.lng;
            const dist = Math.sqrt(dLat * dLat + dLng * dLng);
            if (dist > 0.0002) {
                d.lat += (dLat / dist) * d.speed;
                d.lng += (dLng / dist) * d.speed;
                d.heading = Math.atan2(dLng, dLat) * 180 / Math.PI;
            } else {
                d.lat = d.targetLat; d.lng = d.targetLng;
                d.isFlying = false; d.status = "Đợi xác nhận";
            }
            changed = true;
        }
    });
    if (changed) io.emit("update_ui", droneFleet);
}, 100);