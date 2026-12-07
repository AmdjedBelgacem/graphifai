import { formatDate, formatBytes, truncate, cn } from "../utils";

describe("formatDate", () => {
  it("should format ISO date string", () => {
    const result = formatDate("2026-01-15T10:30:00Z");
    expect(result).toContain("Jan 15, 2026");
  });

  it("should format Date object", () => {
    const date = new Date("2026-01-15T10:30:00Z");
    const result = formatDate(date);
    expect(result).toContain("Jan 15, 2026");
  });

  it("should handle null", () => {
    const result = formatDate(null);
    expect(result).toBe("");
  });

  it("should handle undefined", () => {
    const result = formatDate(undefined);
    expect(result).toBe("");
  });
});

describe("formatBytes", () => {
  it("should format 0 bytes", () => {
    expect(formatBytes(0)).toBe("0 Bytes");
  });

  it("should format kilobytes", () => {
    expect(formatBytes(1024)).toBe("1 KB");
  });

  it("should format megabytes", () => {
    expect(formatBytes(1048576)).toBe("1 MB");
  });
});

describe("truncate", () => {
  it("should not truncate short strings", () => {
    expect(truncate("hello", 10)).toBe("hello");
  });

  it("should truncate long strings", () => {
    expect(truncate("hello world this is long", 10)).toBe("hello worl...");
  });
});

describe("cn", () => {
  it("should merge class names", () => {
    expect(cn("px-4", "py-2")).toBe("px-4 py-2");
  });
});
