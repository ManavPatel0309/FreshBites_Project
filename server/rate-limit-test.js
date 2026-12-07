const express = require("express");
const { rateLimit } = require("express-rate-limit");

const app = express();

app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false
}));

app.get("/test", (req, res) => {
    res.status(200).send("Allowed");
});

const server = app.listen(5055, async () => {
    try {
        for (let i = 1; i <= 6; i++) {
            const response = await fetch("http://localhost:5055/test");
            console.log(`Attempt ${i}: HTTP ${response.status}`);
        }
    } catch (error) {
        console.error("Test failed:", error.message);
    } finally {
        server.close();
    }
});
