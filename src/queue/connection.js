import Redis from 'ioredis';
import 'dotenv/config';

const REDIS_URL = process.env.REDIS_URL;

export function createConnection() {
  const conn = new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });

  conn.on('error', (err) => {
    console.error(`[Redis] Connection error: ${err.message}`);
  });

  conn.on('connect', () => {
    console.log(`[Redis] Connected to ${REDIS_URL}`);
  });

  return conn;
}

export const connection = createConnection();

export default connection;
