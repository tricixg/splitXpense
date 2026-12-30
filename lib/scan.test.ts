import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { readReceipt } = await import("@/lib/scan");

let server: Server;
let sent: Record<string, unknown>;
let reply: { stop_reason: string; receipt: object };
const receipt = {
  is_receipt: true, merchant: " Lau Pa Sat ", date: "2026-12-28", currency: "SGD", category: "food",
  items: [{ name: "Tiger beer", quantity: 3, amount: 36 }],
  service_charge: 3.6, tax: 3.56, discount: 0, rounding: -0.01, total: 43.15,
};

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk)).on("end", () => {
      sent = JSON.parse(body);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({
        id: "m", type: "message", role: "assistant", model: sent.model, stop_reason: reply.stop_reason,
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [
          { type: "thinking", thinking: "", signature: "x" },
          { type: "text", text: JSON.stringify(reply.receipt) },
        ],
      }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});

const read = () => readReceipt({ data: "aGk=", type: "image/jpeg" }, "SGD");

it("turns the reply into the form's text fields", async () => {
  reply = { stop_reason: "end_turn", receipt };
  expect(await read()).toEqual({
    title: "Lau Pa Sat", date: "2026-12-28", currency: "SGD", category: "food",
    items: [{ name: "Tiger beer", quantity: "3", amount: "36.00" }],
    service: "3.60", tax: "3.56", discount: "", rounding: "-0.01", total: "43.15",
  });
  expect(sent).not.toHaveProperty("fallbacks"); // this model rejects them
});

it("says when there is no receipt, and fails when the model declines", async () => {
  reply = { stop_reason: "end_turn", receipt: { ...receipt, is_receipt: false, items: [] } };
  expect(await read()).toBeNull();
  reply = { stop_reason: "refusal", receipt };
  await expect(read()).rejects.toThrow(/refusal/);
});
