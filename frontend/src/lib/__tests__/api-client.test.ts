import { ApiClient, ApiError } from "../api-client";

const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

describe("ApiClient", () => {
  let client: ApiClient;

  beforeEach(() => {
    vi.clearAllMocks();
    client = new ApiClient("");
  });

  it("should make GET requests", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: "test" }),
    });

    const result = await client.get("/test");
    expect(result).toEqual({ data: "test" });
    expect(mockFetch).toHaveBeenCalledWith(
      "/test",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("should make POST requests with body", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ id: "123" }),
    });

    const result = await client.post("/test", { body: { name: "test" } });
    expect(result).toEqual({ id: "123" });
    expect(mockFetch).toHaveBeenCalledWith(
      "/test",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "test" }),
      }),
    );
  });

  it("should set auth token header", async () => {
    client.setAuthToken("test-token");
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({}),
    });

    await client.get("/test");
    expect(mockFetch).toHaveBeenCalledWith(
      "/test",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer test-token",
        }),
      }),
    );
  });

  it("should throw ApiError on non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ detail: "Not found" }),
    });

    const promise = client.get("/not-found");
    await expect(promise).rejects.toThrow("Not found");
    await expect(promise).rejects.toThrow(ApiError);
  });
});
