import type {BuyerProfile} from './billing-profile.mjs';
export function emptyBuyerProfile():BuyerProfile;
export function billingProfileSuggestions(value:unknown,organizationId:string,kind:'agency'|'factory'):BuyerProfile|null;
