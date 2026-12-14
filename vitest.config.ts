import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    // Each test that uses the database takes one to three seconds. The usual
    // five second limit leaves too little room when the machine is busy.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    globalSetup: ['tests/global-setup.ts'],
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        'postgres://ballykeel:ballykeel@localhost:5433/ballykeel_test',
      NODE_ENV: 'test',
    },
  },
});
