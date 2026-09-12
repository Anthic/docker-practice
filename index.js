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


//rate limiter

// const RATE_LIMIT_WINDOW_MS = 10000
// const RATE_LIMIT_MAX_REQUESTS = 5

// async function rateLimiting(req, res, next) {
//     const identifier = req.ip
//     const key = `ratelimit:${identifier}`
//     const now = Date.now()
//     const windowStart = now - RATE_LIMIT_WINDOW_MS

//     try {
//         await redisClient.zRemRangeByScore(key, 0, windowStart)

//         const requestCount = await redisClient.zCard(key)

//         if (requestCount >= RATE_LIMIT_MAX_REQUESTS) {
//             return res.status(429).json({
//             error: 'Too many requests. Please slow down.',
//             retryAfterMs: RATE_LIMIT_WINDOW_MS               
//             })
//         }
//         await redisClient.zAdd(key, {
//             score: now, 
//             value: `${now}-${Math.random()}`
//         })

//         await redisClient.expire(key, Math.ceil(RATE_LIMIT_WINDOW_MS / 1000))
//         next()
//     } catch (error) {
//         console.log('Rate Limiter Error: ', error)
//         next()
//     }
// }


// Rate limiting factory 

function createRateLimiter({windowMs, maxRequests, routeName}) {
    return async function rateLimiter(req, res, next) {
        const identifier = req.ip
        const key = `ratelimit:${routeName}:${identifier}`
        const now = Date.now()
        const windowStart = now - windowMs
        try {
            await redisClient.zRemRangeByScore(key, 0, windowStart);
            const requestCount = await redisClient.zCard(key);
        
            if (requestCount >= maxRequests) {
                return res.status(429).json({
                error: `Too many requests to ${routeName}. Please slow down.`,
                limit: maxRequests,
                windowMs
                });
            }
        
            await redisClient.zAdd(key, {
                score: now,
                value: `${now}-${Math.random()}`
            });
            await redisClient.expire(key, Math.ceil(windowMs / 1000));
        
            next();            
        } catch (error) {
            console.error(`Rate limiter error on ${routeName}:`, error);
          next();
        }
    }
}

const counterLimiter = createRateLimiter({
    windowMs : 10000,
  maxRequests : 10,
    routeName : 'counter'
})

const visitsWriteLimiter = createRateLimiter({
  windowMs: 10000,
  maxRequests: 3,
  routeName: 'visits-write'
});
 
const visitsReadLimiter = createRateLimiter({
  windowMs: 10000,
  maxRequests: 8,
  routeName: 'visits-read'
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
   


  app.get('/counter',counterLimiter, async (req, res) => {
    const count = await redisClient.incr('hit_counter');
    res.json({ count });
  });

  app.post('/visits', visitsWriteLimiter, async (req, res) => {
    await pgPool.query('INSERT INTO visits DEFAULT VALUES');
    res.json({ message: 'Visit recorded' });
  });

  app.get('/visits',visitsReadLimiter, async (req, res) => {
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