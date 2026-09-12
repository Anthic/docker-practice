const express = require('express');
const redis = require('redis');
const { Pool } = require('pg');

const app = express();
const PORT = 3000;

const redisClient = redis.createClient({
  url: 'redis://redis:6379'
});
redisClient.on('error', (err) => console.error('Redis error:', err));

// 'db' is the service name we'll define in docker-compose.yml
const pgPool = new Pool({
  host: 'db',
  user: 'appuser',
  password: 'apppass',
  database: 'appdb',
  port: 5432
});

async function start() {
  await redisClient.connect();
  console.log('Connected to Redis');

  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS visits (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  console.log('Connected to Postgres, table ready');

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/counter', async (req, res) => {
    const count = await redisClient.incr('hit_counter');
    res.json({ count });
  });

  app.post('/visits', async (req, res) => {
    await pgPool.query('INSERT INTO visits DEFAULT VALUES');
    res.json({ message: 'Visit recorded' });
  });

  app.get('/visits', async (req, res) => {
    const result = await pgPool.query('SELECT COUNT(*) FROM visits');
    res.json({ count: parseInt(result.rows[0].count) });
  });

  app.listen(PORT, () => {
    console.log(`App running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start app:', err);
  process.exit(1);
});