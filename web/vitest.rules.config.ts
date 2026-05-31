import { defineConfig } from "vitest/config";

// Separate config for Firestore rules tests. They require the Firestore
// emulator running on localhost:8080 and take longer than the unit suite,
// so they're kept out of the default `npm test` loop. Run with:
//   firebase emulators:start --only firestore
//   npm run test:rules
export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["tests/firestore-rules/**/*.{test,spec}.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
