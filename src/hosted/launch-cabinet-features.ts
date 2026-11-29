import {createContext} from "react";
import type {CabinetFeatures} from "../modules/auth/registration/contract/registration-client";

// Renderer hints from the installed launch only; every workspace API still verifies access.
export const LaunchCabinetFeatures=createContext<CabinetFeatures|undefined>(undefined);
