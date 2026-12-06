const crypto = require('crypto');
const db = require('./db');
const { createApp } = require('./app');

// Secret for signing login tokens. Set JWT_SECRET to keep users logged in
// across server restarts; without it a random one is made at each start.
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
    jwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn('JWT_SECRET is not set: using a random secret, so logins end when the server restarts.');
}

// Websites allowed to call this API, comma-separated.
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

async function connectToDatabase() {
    try {
        await db.connect();
        console.log("Connected to the database.");
    } catch (err) {
        console.error("Could not connect to the database:", err);
    }
}

connectToDatabase();

const app = createApp({ db, jwtSecret, allowedOrigins });

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
