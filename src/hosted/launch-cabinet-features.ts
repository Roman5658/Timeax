import {createContext} from "react";
import type {CabinetFeatures} from "../modules/auth/registration/contract/registration-client";

import type {WorkspaceAccess} from "./workspace-access";

// Renderer hints from the installed launch only; every workspace API still verifies access.
// foremanScope only seeds the first paint of a factory team leader; the
// cabinet still re-reads the roster on mount and overwrites it.
export type LaunchForemanScope={org:string;member:string;site:string;isOwn:boolean;canSendOwn:boolean;name?:string};
export const LaunchCabinetFeatures=createContext<{features:CabinetFeatures;access?:WorkspaceAccess;foremanScope?:LaunchForemanScope}|undefined>(undefined);
