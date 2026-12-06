import {createContext} from "react";
import type {CabinetFeatures} from "../modules/auth/registration/contract/registration-client";

import type {WorkspaceAccess} from "./workspace-access";

// Renderer hints from the installed launch only; every workspace API still verifies access.
export const LaunchCabinetFeatures=createContext<{features:CabinetFeatures;access?:WorkspaceAccess}|undefined>(undefined);
