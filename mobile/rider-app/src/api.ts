import { createConmartClient, createSecureTokenStore, readPublicApiBaseUrl, RIDER_TOKEN_KEY } from "@conmart/shared";
import * as SecureStore from "expo-secure-store";

export const api = createConmartClient({
  baseUrl: readPublicApiBaseUrl(),
  tokenStore: createSecureTokenStore(SecureStore),
  tokenKey: RIDER_TOKEN_KEY,
});
