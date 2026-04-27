import { DuckDBInstance } from '@duckdb/node-api';
import { existsSync } from 'fs';

const filePath = process.argv[2];

if (!existsSync(filePath)) {
  console.error(`File not found: ${filePath}`);
  console.log('Usage: node src/utils/inspectParquet.js [path/to/file.parquet]');
  process.exit(1);
}

const instance = await DuckDBInstance.create(':memory:');
const conn = await instance.connect();

console.log(`\nInspecting: ${filePath}\n`);

try {
  const schemaResult = await conn.run(`DESCRIBE SELECT * FROM read_parquet('${filePath}') LIMIT 0`);
  const schemaRows = await schemaResult.getRowObjects();
  const schema = schemaRows.map((row) => ({
    column: String(row.column_name),
    type: String(row.column_type),
  }));
  console.log('Schema:');
  console.table(schema);

  const countResult = await conn.run(`SELECT COUNT(*) as cnt FROM read_parquet('${filePath}')`);
  const countRows = await countResult.getRows();
  const count = countRows[0]?.[0] ?? 0;
  console.log(`\nTotal rows in file: ${count} (not all are displayed)`);


  const sampleResult = await conn.run(`SELECT * FROM read_parquet('${filePath}') LIMIT 200`);
  const rows = await sampleResult.getRowObjects();
  console.log(`\nSample rows shown: ${rows.length} (first up to 200)`);
  console.table(rows.slice(0, 200));
} finally {
  conn.disconnectSync();
  instance.closeSync();
}
