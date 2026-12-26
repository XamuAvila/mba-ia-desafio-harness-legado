// Única leitura de process.env fora do banco (config/env.ts, que exige DATABASE_URL).
// Os testes unitários importam este arquivo, por isso nada aqui é obrigatório.
export const settings = {
  port: process.env.PORT || 4000,
  localUrl: `http://localhost:${process.env.PORT || 4000}`,
  webOrigin: process.env.WEB_ORIGIN || 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret',
  uploadDir: process.env.UPLOAD_DIR || '/tmp/balcao/uploads',
  aiMode: process.env.AI_MODE,
  openaiApiKey: process.env.OPENAI_API_KEY,
  triageIntervalMs: Number(process.env.TRIAGE_INTERVAL_MS || 2000),
}
