import { createMutable } from "solid-js/store";

export const storeAppStatus = createMutable({
  wsConnected: false,
  loggedIn: false,
  kicked: false,
  hasServerinfo: false,
});

export namespace useStoreAppStatus {
  // AuthGuard の監視発火より先に kicked を立て、単一遷移で isKicked=1 を付与する
  export const kickAuthSession = () => {
    storeAppStatus.kicked = true;
    storeAppStatus.loggedIn = false;
  };
}
