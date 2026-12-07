import { renderHook } from "@testing-library/react";
import { usePermissions } from "../usePermissions";
import { useWorkspaceStore } from "@/stores/workspaceStore";

vi.mock("@/stores/workspaceStore");

function createMockStore(overrides: Record<string, any> = {}) {
  const state = {
    currentWorkspace: null,
    workspaces: [],
    setCurrentWorkspace: vi.fn(),
    setWorkspaces: vi.fn(),
    clear: vi.fn(),
    ...overrides,
  };
  return (selector: any) => (selector ? selector(state) : state);
}

describe("usePermissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return false for all permissions when no workspace", () => {
    vi.mocked(useWorkspaceStore).mockImplementation(createMockStore());

    const { result } = renderHook(() => usePermissions());
    expect(result.current.canTrain).toBe(false);
    expect(result.current.canDeploy).toBe(false);
    expect(result.current.canManageMembers).toBe(false);
    expect(result.current.canUploadData).toBe(false);
    expect(result.current.canExport).toBe(false);
    expect(result.current.canDelete).toBe(false);
  });

  it("should allow owner to do everything", () => {
    vi.mocked(useWorkspaceStore).mockImplementation(
      createMockStore({ currentWorkspace: { role: "owner" } }),
    );

    const { result } = renderHook(() => usePermissions());
    expect(result.current.canTrain).toBe(true);
    expect(result.current.canDeploy).toBe(true);
    expect(result.current.canManageMembers).toBe(true);
    expect(result.current.canUploadData).toBe(true);
    expect(result.current.canExport).toBe(true);
    expect(result.current.canDelete).toBe(true);
  });

  it("should allow viewer only view permissions", () => {
    vi.mocked(useWorkspaceStore).mockImplementation(
      createMockStore({ currentWorkspace: { role: "viewer" } }),
    );

    const { result } = renderHook(() => usePermissions());
    expect(result.current.canTrain).toBe(false);
    expect(result.current.canDeploy).toBe(false);
    expect(result.current.canManageMembers).toBe(false);
    expect(result.current.canUploadData).toBe(false);
    expect(result.current.canExport).toBe(false);
    expect(result.current.canDelete).toBe(false);
    expect(result.current.isOwner).toBe(false);
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.isModeler).toBe(false);
  });

  it("should allow modeler to train but not manage members", () => {
    vi.mocked(useWorkspaceStore).mockImplementation(
      createMockStore({ currentWorkspace: { role: "modeler" } }),
    );

    const { result } = renderHook(() => usePermissions());
    expect(result.current.canTrain).toBe(true);
    expect(result.current.canManageMembers).toBe(false);
    expect(result.current.canDeploy).toBe(true);
    expect(result.current.canUploadData).toBe(true);
  });

  it("should check custom permissions override role defaults", () => {
    vi.mocked(useWorkspaceStore).mockImplementation(
      createMockStore({
        currentWorkspace: { role: "viewer", permissions: ["train_models", "deploy_models"] },
      }),
    );

    const { result } = renderHook(() => usePermissions());
    const { hasPermission } = result.current;
    expect(hasPermission("train_models")).toBe(true);
    expect(hasPermission("deploy_models")).toBe(true);
    expect(hasPermission("view_data")).toBe(false);
  });
});
