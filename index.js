
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Telegraf } = require('telegraf');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ========== VERİ DOSYALARI ==========
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

const BOTS_FILE = path.join(DATA_DIR, 'bots.json');
const ADMINS_FILE = path.join(DATA_DIR, 'admins.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const BANNED_FILE = path.join(DATA_DIR, 'banned.json');
const LOGS_FILE = path.join(DATA_DIR, 'logs.json');

function readJSON(file) {
    if (!fs.existsSync(file)) return {};
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}
function writeJSON(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

let bots = readJSON(BOTS_FILE);
let admins = readJSON(ADMINS_FILE);
let users = readJSON(USERS_FILE);
let banned = readJSON(BANNED_FILE);
let logs = readJSON(LOGS_FILE);

// ========== TELEGRAM BOT YÖNETİMİ ==========
let botClients = {};

function createTelegramBot(token, botId, addedBy) {
    if (botClients[token]) return botClients[token];
    
    const bot = new Telegraf(token);

    bot.start(async (ctx) => {
        const userId = ctx.from.id;
        const username = ctx.from.username || ctx.from.first_name || 'Bilinmiyor';
        
        if (!users[userId]) {
            users[userId] = { id: userId, username, firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString() };
            writeJSON(USERS_FILE, users);
        } else {
            users[userId].lastSeen = new Date().toISOString();
            writeJSON(USERS_FILE, users);
        }

        if (banned[userId]) {
            return ctx.reply('❌ Bu botu kullanma yetkiniz yok!');
        }

        if (!bots[botId] || !bots[botId].active) {
            if (!admins[userId]) {
                return ctx.reply('⏳ Bot şu anda pasif durumda.');
            }
        }

        if (admins[userId]) {
            return ctx.replyWithHTML(`<b>🔐 Admin Paneli</b>\n\n<a href="http://localhost:${PORT}/admin">📊 Paneli Aç</a>`);
        }

        ctx.reply('👋 Hoş geldiniz! Bot aktif durumda.');
    });

    bot.on('text', async (ctx) => {
        const userId = ctx.from.id;
        const username = ctx.from.username || ctx.from.first_name || 'Bilinmiyor';
        const text = ctx.message.text;

        if (!users[userId]) {
            users[userId] = { id: userId, username, firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString() };
            writeJSON(USERS_FILE, users);
        } else {
            users[userId].lastSeen = new Date().toISOString();
            writeJSON(USERS_FILE, users);
        }

        if (banned[userId]) {
            return ctx.reply('❌ Bu botu kullanma yetkiniz yok!');
        }

        if (admins[userId]) {
            if (text === '/status') {
                const botStatus = Object.values(bots).map(b => 
                    `🤖 ${b.name}: ${b.status} (${b.username || 'Bağlanıyor...'})`
                ).join('\n');
                return ctx.reply(`📊 Bot Durumları:\n${botStatus}`);
            }
            if (text === '/users') {
                const userList = Object.values(users).slice(0, 20).map(u => 
                    `👤 ${u.username} (${u.id})`
                ).join('\n');
                return ctx.reply(`📋 Son Kullanıcılar:\n${userList}`);
            }
        }

        if (!bots[botId] || !bots[botId].active) {
            if (!admins[userId]) {
                return ctx.reply('⏳ Bot şu anda pasif durumda.');
            }
        }
    });

    bot.launch().then(() => {
        console.log(`✅ Telegram bot bağlandı!`);
        bots[botId].status = 'online';
        bots[botId].username = 'Telegram Bot';
        bots[botId].connectedAt = new Date().toISOString();
        writeJSON(BOTS_FILE, bots);
        
        logs[Date.now()] = {
            type: 'bot_connected',
            botId: botId,
            botName: 'Telegram Bot',
            addedBy: addedBy,
            timestamp: new Date().toISOString()
        };
        writeJSON(LOGS_FILE, logs);
    }).catch(err => {
        console.log(`❌ Bot hatası: ${err.message}`);
        bots[botId].status = 'error';
        writeJSON(BOTS_FILE, bots);
    });

    botClients[token] = bot;
    return bot;
}

// ========== API ==========

app.post('/api/bot/add', (req, res) => {
    const { token, name, addedBy } = req.body;
    if (!token) return res.json({ success: false, error: 'Token gerekli' });
    
    const botId = Date.now().toString();
    bots[botId] = {
        id: botId,
        token: token,
        name: name || 'İsimsiz Bot',
        status: 'connecting',
        active: false,
        username: 'Bağlanıyor...',
        addedBy: addedBy || 'Bilinmiyor',
        createdAt: new Date().toISOString()
    };
    writeJSON(BOTS_FILE, bots);

    try {
        createTelegramBot(token, botId, addedBy || 'Bilinmiyor');
    } catch (e) {
        bots[botId].status = 'error';
        writeJSON(BOTS_FILE, bots);
        return res.json({ success: false, error: e.message });
    }

    res.json({ success: true, botId });
});

app.post('/api/bot/toggle', (req, res) => {
    const { botId } = req.body;
    if (!bots[botId]) return res.json({ success: false, error: 'Bot bulunamadı' });
    
    bots[botId].active = !bots[botId].active;
    writeJSON(BOTS_FILE, bots);
    res.json({ success: true, active: bots[botId].active });
});

app.post('/api/bot/delete', (req, res) => {
    const { botId } = req.body;
    if (!bots[botId]) return res.json({ success: false, error: 'Bot bulunamadı' });
    
    const token = bots[botId].token;
    if (botClients[token]) {
        botClients[token].stop();
        delete botClients[token];
    }
    delete bots[botId];
    writeJSON(BOTS_FILE, bots);
    res.json({ success: true });
});

app.post('/api/admin/add', (req, res) => {
    const { userId, username } = req.body;
    if (!userId) return res.json({ success: false, error: 'User ID gerekli' });
    
    admins[userId] = {
        id: userId,
        username: username || 'Bilinmiyor',
        addedAt: new Date().toISOString()
    };
    writeJSON(ADMINS_FILE, admins);
    res.json({ success: true });
});

app.post('/api/admin/remove', (req, res) => {
    const { userId } = req.body;
    if (!admins[userId]) return res.json({ success: false, error: 'Admin bulunamadı' });
    
    delete admins[userId];
    writeJSON(ADMINS_FILE, admins);
    res.json({ success: true });
});

app.post('/api/banned/add', (req, res) => {
    const { userId, username } = req.body;
    if (!userId) return res.json({ success: false, error: 'User ID gerekli' });
    
    banned[userId] = {
        id: userId,
        username: username || 'Bilinmiyor',
        bannedAt: new Date().toISOString()
    };
    writeJSON(BANNED_FILE, banned);
    res.json({ success: true });
});

app.post('/api/banned/remove', (req, res) => {
    const { userId } = req.body;
    if (!banned[userId]) return res.json({ success: false, error: 'Yasaklı kullanıcı bulunamadı' });
    
    delete banned[userId];
    writeJSON(BANNED_FILE, banned);
    res.json({ success: true });
});

app.get('/api/data', (req, res) => {
    res.json({
        bots: Object.values(bots),
        admins: Object.values(admins),
        users: Object.values(users),
        banned: Object.values(banned),
        logs: Object.values(logs).slice(-50)
    });
});

// ========== HTML ARAYÜZ (INDEX.JS İÇİNE GÖMÜLÜ) ==========
app.get('/', (req, res) => {
    res.send(`
<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Telegram Bot Manager</title>
    <style>
        * { margin:0; padding:0; box-sizing:border-box; }
        body { background:#0a0a0a; color:#e0e0e0; font-family:'Segoe UI',Arial,sans-serif; padding:20px; }
        .container { max-width:1200px; margin:auto; }
        .header { display:flex; justify-content:space-between; align-items:center; padding:15px 20px; background:#111; border-radius:12px; border:1px solid #222; margin-bottom:20px; flex-wrap:wrap; gap:10px; }
        .header h1 { color:#00ff88; font-size:24px; }
        .stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin-bottom:20px; }
        .stat-card { background:#111; border:1px solid #222; border-radius:10px; padding:15px; text-align:center; }
        .stat-card .num { font-size:28px; font-weight:700; color:#00ff88; }
        .stat-card .label { font-size:12px; color:#666; margin-top:4px; }
        .panel { background:#111; border:1px solid #222; border-radius:12px; padding:20px; margin-bottom:20px; }
        .panel h2 { color:#00ff88; font-size:16px; margin-bottom:12px; }
        .form-row { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
        .form-row input, .form-row select { flex:1; min-width:150px; padding:10px 14px; background:#1a1a1a; border:1px solid #333; border-radius:8px; color:#fff; font-size:13px; }
        .form-row input:focus { border-color:#00ff88; outline:none; }
        .btn { padding:10px 20px; border:none; border-radius:8px; cursor:pointer; font-weight:600; font-size:13px; transition:0.2s; }
        .btn:hover { opacity:0.85; }
        .btn-primary { background:#00ff88; color:#000; }
        .btn-danger { background:#ff4444; color:#fff; }
        .btn-secondary { background:#333; color:#fff; }
        .btn-warning { background:#ffaa00; color:#000; }
        .table-wrap { overflow-x:auto; }
        table { width:100%; border-collapse:collapse; font-size:13px; }
        th { background:#1a1a1a; color:#888; padding:10px 12px; text-align:left; border-bottom:1px solid #222; }
        td { padding:10px 12px; border-bottom:1px solid #1a1a1a; }
        .status-online { color:#00ff88; }
        .status-error { color:#ff4444; }
        .status-connecting { color:#ffaa00; }
        .badge { display:inline-block; padding:2px 10px; border-radius:12px; font-size:11px; }
        .badge-success { background:#00ff88; color:#000; }
        .badge-danger { background:#ff4444; color:#fff; }
        .badge-warning { background:#ffaa00; color:#000; }
        .flex { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
        .log-box { max-height:200px; overflow:auto; background:#0d0d0d; border-radius:8px; padding:8px; border:1px solid #1a1a1a; font-size:12px; }
        .log-box .entry { padding:4px 8px; border-bottom:1px solid #1a1a1a; color:#888; }
        .log-box .entry .time { color:#555; margin-right:8px; }
        @media(max-width:600px){ .form-row input { min-width:100%; } }
    </style>
</head>
<body>
<div class="container">
    <div class="header">
        <h1>🤖 Telegram Bot Manager</h1>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <span style="color:#666;font-size:13px;">🟢 Online: <span id="onlineCount">0</span></span>
            <span style="color:#666;font-size:13px;">📦 Toplam: <span id="totalCount">0</span></span>
        </div>
    </div>

    <div class="stats">
        <div class="stat-card"><div class="num" id="statBots">0</div><div class="label">Toplam Bot</div></div>
        <div class="stat-card"><div class="num" id="statOnline">0</div><div class="label">Online</div></div>
        <div class="stat-card"><div class="num" id="statUsers">0</div><div class="label">Kullanıcı</div></div>
        <div class="stat-card"><div class="num" id="statAdmins">0</div><div class="label">Admin</div></div>
    </div>

    <!-- BOT EKLE -->
    <div class="panel">
        <h2>➕ Bot Ekle</h2>
        <div class="form-row">
            <input type="text" id="botToken" placeholder="Telegram Bot Token">
            <input type="text" id="botName" placeholder="Bot Adı (opsiyonel)">
            <input type="text" id="addedBy" placeholder="Ekleyen (isim veya ID)">
            <button class="btn btn-primary" onclick="addBot()">➕ Ekle</button>
        </div>
    </div>

    <!-- ADMIN EKLE -->
    <div class="panel">
        <h2>👑 Admin Ekle / Kaldır</h2>
        <div class="form-row">
            <input type="text" id="adminId" placeholder="Kullanıcı ID">
            <input type="text" id="adminName" placeholder="Kullanıcı Adı">
            <button class="btn btn-warning" onclick="addAdmin()">➕ Admin Ekle</button>
            <button class="btn btn-danger" onclick="removeAdmin()">❌ Admin Kaldır</button>
        </div>
    </div>

    <!-- BOT LİSTESİ -->
    <div class="panel">
        <h2>📋 Bot Listesi</h2>
        <div class="table-wrap">
            <table>
                <thead><tr><th>Ad</th><th>Durum</th><th>Kullanıcı</th><th>Ekleyen</th><th>Oluşturma</th><th>İşlem</th></tr></thead>
                <tbody id="botTable"></tbody>
            </table>
        </div>
    </div>

    <!-- KULLANICI LİSTESİ -->
    <div class="panel">
        <h2>👤 Kullanıcı Listesi</h2>
        <div class="table-wrap">
            <table>
                <thead><tr><th>ID</th><th>Kullanıcı</th><th>İlk Görülme</th><th>Son Görülme</th><th>İşlem</th></tr></thead>
                <tbody id="userTable"></tbody>
            </table>
        </div>
    </div>

    <!-- LOGLAR -->
    <div class="panel">
        <h2>📜 Loglar</h2>
        <div class="log-box" id="logBox"></div>
    </div>
</div>

<script>
    // ========== VERİ ÇEK ==========
    async function fetchData() {
        const res = await fetch('/api/data');
        return await res.json();
    }

    // ========== RENDER ==========
    async function render() {
        const data = await fetchData();
        
        document.getElementById('statBots').textContent = data.bots.length;
        document.getElementById('statOnline').textContent = data.bots.filter(b => b.status === 'online').length;
        document.getElementById('statUsers').textContent = data.users.length;
        document.getElementById('statAdmins').textContent = data.admins.length;
        document.getElementById('totalCount').textContent = data.bots.length;
        document.getElementById('onlineCount').textContent = data.bots.filter(b => b.status === 'online').length;

        // Bot tablosu
        let botHtml = '';
        data.bots.forEach(b => {
            const statusClass = b.status === 'online' ? 'status-online' : b.status === 'error' ? 'status-error' : 'status-connecting';
            botHtml += `<tr>
                <td><strong>${b.name}</strong></td>
                <td class="${statusClass}">${b.status}</td>
                <td>${b.username || 'Bağlanıyor...'}</td>
                <td>${b.addedBy || 'Bilinmiyor'}</td>
                <td>${b.createdAt ? new Date(b.createdAt).toLocaleDateString() : '-'}</td>
                <td>
                    <button class="btn btn-primary" style="padding:4px 10px;font-size:11px;" onclick="toggleBot('${b.id}')">${b.active ? '🔴 Pasif' : '🟢 Aktif'}</button>
                    <button class="btn btn-danger" style="padding:4px 10px;font-size:11px;" onclick="deleteBot('${b.id}')">🗑️ Sil</button>
                </td>
            </tr>`;
        });
        document.getElementById('botTable').innerHTML = botHtml || '<tr><td colspan="6" style="text-align:center;color:#555;">Bot bulunamadı</td></tr>';

        // Kullanıcı tablosu
        let userHtml = '';
        data.users.slice(-20).reverse().forEach(u => {
            userHtml += `<tr>
                <td>${u.id}</td>
                <td>${u.username}</td>
                <td>${u.firstSeen ? new Date(u.firstSeen).toLocaleString() : '-'}</td>
                <td>${u.lastSeen ? new Date(u.lastSeen).toLocaleString() : '-'}</td>
                <td>
                    <button class="btn btn-danger" style="padding:4px 10px;font-size:11px;" onclick="banUser('${u.id}','${u.username}')">🚫 Yasakla</button>
                </td>
            </tr>`;
        });
        document.getElementById('userTable').innerHTML = userHtml || '<tr><td colspan="5" style="text-align:center;color:#555;">Kullanıcı bulunamadı</td></tr>';

        // Loglar
        let logHtml = '';
        data.logs.forEach(l => {
            logHtml += `<div class="entry"><span class="time">${l.timestamp ? new Date(l.timestamp).toLocaleString() : '-'}</span>${l.type} - ${l.botName || ''} (${l.addedBy || ''})</div>`;
        });
        document.getElementById('logBox').innerHTML = logHtml || '<div style="color:#555;text-align:center;padding:10px;">Log bulunamadı</div>';
    }

    // ========== BOT İŞLEMLERİ ==========
    async function addBot() {
        const token = document.getElementById('botToken').value.trim();
        const name = document.getElementById('botName').value.trim();
        const addedBy = document.getElementById('addedBy').value.trim();
        if (!token) return alert('Token girin!');
        
        const res = await fetch('/api/bot/add', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ token, name, addedBy })
        });
        const data = await res.json();
        if (data.success) {
            document.getElementById('botToken').value = '';
            document.getElementById('botName').value = '';
            render();
        } else {
            alert('Hata: ' + data.error);
        }
    }

    async function toggleBot(botId) {
        await fetch('/api/bot/toggle', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ botId })
        });
        render();
    }

    async function deleteBot(botId) {
        if (!confirm('Bot silinsin mi?')) return;
        await fetch('/api/bot/delete', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ botId })
        });
        render();
    }

    // ========== ADMIN İŞLEMLERİ ==========
    async function addAdmin() {
        const userId = document.getElementById('adminId').value.trim();
        const username = document.getElementById('adminName').value.trim();
        if (!userId) return alert('User ID girin!');
        
        await fetch('/api/admin/add', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ userId, username })
        });
        document.getElementById('adminId').value = '';
        document.getElementById('adminName').value = '';
        render();
    }

    async function removeAdmin() {
        const userId = document.getElementById('adminId').value.trim();
        if (!userId) return alert('User ID girin!');
        if (!confirm('Admin kaldırılsın mı?')) return;
        
        await fetch('/api/admin/remove', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ userId })
        });
        document.getElementById('adminId').value = '';
        render();
    }

    // ========== KULLANICI YASAKLA ==========
    async function banUser(userId, username) {
        if (!confirm(`${username} (${userId}) yasaklansın mı?`)) return;
        await fetch('/api/banned/add', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ userId, username })
        });
        render();
    }

    // ========== OTOMATİK YENİLEME ==========
    setInterval(render, 5000);
    render();
</script>
</body>
</html>
    `);
});

// ========== ADMIN PANELİ ==========
app.get('/admin', (req, res) => {
    res.redirect('/');
});

// ========== SERVER ==========
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server: http://localhost:${PORT}`);
    console.log('📱 Telegram Bot Manager çalışıyor');
});