import { describe, expect, it } from "vitest";
import type { ErrorGraphEventInput } from "@error-graph/shared";
import { QueueFullError } from "./errors.js";
import { BoundedQueue } from "./queue.js";
import type { QueueJob } from "./queue.js";
import { fakeLogger } from "./test-helpers.js";

function job(id: string): QueueJob {
  return { projectId: "proj", events: [{ eventId: id } as unknown as ErrorGraphEventInput] };
}

describe("BoundedQueue", () => {
  it("processes jobs FIFO and drain resolves when idle", async () => {
    const seen: string[] = [];
    const queue = new BoundedQueue(
      async (item) => {
        seen.push(item.events[0]?.eventId ?? "?");
      },
      10,
      fakeLogger(),
    );
    queue.enqueue(job("a"));
    queue.enqueue(job("b"));
    await queue.drain();
    expect(seen).toEqual(["a", "b"]);
    expect(queue.pending).toBe(0);
  });

  it("rejects new work when the queue is full", () => {
    const queue = new BoundedQueue(async () => {}, 2, fakeLogger());
    queue.enqueue(job("a"));
    queue.enqueue(job("b"));
    expect(() => queue.enqueue(job("c"))).toThrow(QueueFullError);
  });

  it("survives a failing job and continues processing", async () => {
    const seen: string[] = [];
    let calls = 0;
    const queue = new BoundedQueue(
      async (item) => {
        calls += 1;
        if (calls === 1) throw new Error("boom");
        seen.push(item.events[0]?.eventId ?? "?");
      },
      10,
      fakeLogger(),
    );
    queue.enqueue(job("a"));
    queue.enqueue(job("b"));
    await queue.drain();
    expect(seen).toEqual(["b"]);
  });

  it("rejects enqueues after stop", async () => {
    const queue = new BoundedQueue(async () => {}, 10, fakeLogger());
    queue.enqueue(job("a"));
    await queue.stop();
    expect(() => queue.enqueue(job("b"))).toThrow(QueueFullError);
  });
});
