// Board names shared from the sidebar tree (/rbac/main-boards/info-tree) to the board
// page breadcrumb. That tree includes boards shared through roles/groups, which the
// per-user get_all_info_tree API doesn't always return.
export const BOARD_NAMES_KEY = "boardNames";
export const BOARD_NAMES_EVENT = "board-names-updated";

// The board page announces which board it is showing, so the sidebar can highlight it
// (the sidebar stays mounted across navigations and can't rely on its own clicks).
export const ACTIVE_BOARD_KEY = "activeBoardId";
export const ACTIVE_BOARD_EVENT = "active-board-changed";

export function announceActiveBoard(boardId: string | null) {
  if (typeof window === "undefined" || !boardId) return;
  try { sessionStorage.setItem(ACTIVE_BOARD_KEY, boardId); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent(ACTIVE_BOARD_EVENT, { detail: boardId }));
}

type BoardNames = { mainBoards: Record<string, string>; boards: Record<string, string> };

export function readBoardNames(mainBoardId: string | null, boardId: string | null): { mainBoard: string; board: string } {
  if (typeof window === "undefined" || !mainBoardId) return { mainBoard: "", board: "" };
  try {
    const data = JSON.parse(sessionStorage.getItem(BOARD_NAMES_KEY) || "{}") as Partial<BoardNames>;
    return {
      mainBoard: data.mainBoards?.[String(mainBoardId)] ?? "",
      board: boardId ? data.boards?.[`${mainBoardId}:${boardId}`] ?? "" : "",
    };
  } catch {
    return { mainBoard: "", board: "" };
  }
}
