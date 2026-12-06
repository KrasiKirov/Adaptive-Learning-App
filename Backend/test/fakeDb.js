// In-memory stand-in for db.js, so the API can be tested without SQL Server.
function createFakeDb({ users = [], questions = [] } = {}) {
    const rows = users.map((u) => ({ Score: 15, ...u }));
    return {
        rows,
        async findUserByUsername(username) {
            return rows.find((u) => u.Username === username) || null;
        },
        async createUser({ name, username, password }) {
            rows.push({ Name: name, Username: username, Password: password, Score: 15 });
        },
        async updatePassword(username, password) {
            rows.find((u) => u.Username === username).Password = password;
        },
        async getCalculusQuestions() {
            return questions;
        },
    };
}

module.exports = { createFakeDb };
