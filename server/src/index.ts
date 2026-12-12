import "dotenv/config";
import express from "express";
import cors from "cors";
import db from "./db";
import { Request, Response, NextFunction } from "express";
const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.get("/api/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});
app.post("/api/notifications", async (req: Request, res: Response,next: NextFunction) => {
    try {
        const { message, channel } = req.body;
        if (!message || !channel) {
            return res.status(400).json({ error: "Message and channel are required" });
        }
        const [notificationId] = await db("notifications").insert({ message, channel });
        res.status(201).json({ id: notificationId, message, channel });
        
    } catch (error) {
        next(error);
    }
});

app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
  console.error(error);
  res.status(500).json({ error: "Internal Server Error" });
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
})