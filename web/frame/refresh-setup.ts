// Must be imported before react-dom so the refresh hook is in place when the
// renderer initialises.
import * as RefreshRuntime from "react-refresh/runtime";

RefreshRuntime.injectIntoGlobalHook(window);

export default RefreshRuntime;
