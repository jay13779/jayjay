import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.js";
import orderRoutes from "./routes/orders.js";
import scanRoutes from "./routes/scans.js";
import statsRoutes from "./routes/stats.js";
import logRoutes from "./routes/logs.js";

const app = express();
const port = Number(process.env.PORT) || 9091;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

app.get('/api/v1/health', (req, res) => {
  console.log('Health check success');
  res.status(200).json({ status: 'ok' });
});

// Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/orders', orderRoutes);
app.use('/api/v1/scans', scanRoutes);
app.use('/api/v1/stats', statsRoutes);
app.use('/api/v1/logs', logRoutes);

app.listen(port, '0.0.0.0', () => {
  console.log(`Server listening at http://0.0.0.0:${port}/`);
});
