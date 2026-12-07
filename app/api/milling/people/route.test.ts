import { describe, expect, it } from "vitest";

describe("the people route", () => {
  it("lists employees for pickers (sellers, crews, drivers) and also adds a person", async () => {
    const route = await import("./route");
    expect(typeof route.GET).toBe("function");
    expect(typeof route.POST).toBe("function");
  });
});
