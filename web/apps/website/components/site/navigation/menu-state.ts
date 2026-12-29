export interface MegaMenuState {
	openId: string | null;
}

export type MegaMenuAction =
	| { type: "open"; id: string }
	| { type: "toggle"; id: string }
	| { type: "close" }
	| { type: "escape" }
	| { type: "outside" }
	| { type: "navigate" };

export const initialMegaMenuState: MegaMenuState = { openId: null };

/**
 * Pure state machine for the shared desktop mega menu surface.
 * Only one menu is open at a time; escape, outside click and navigation close it.
 */
export function megaMenuReducer(
	state: MegaMenuState,
	action: MegaMenuAction,
): MegaMenuState {
	switch (action.type) {
		case "open":
			return state.openId === action.id ? state : { openId: action.id };
		case "toggle":
			return { openId: state.openId === action.id ? null : action.id };
		case "close":
		case "escape":
		case "outside":
		case "navigate":
			return state.openId === null ? state : { openId: null };
		default:
			return state;
	}
}
