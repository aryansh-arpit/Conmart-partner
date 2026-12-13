import { createConmartClient, createSecureTokenStore, CUSTOMER_TOKEN_KEY, readPublicApiBaseUrl } from "@conmart/shared";
import * as SecureStore from "expo-secure-store";

export const api = createConmartClient({
  baseUrl: readPublicApiBaseUrl(),
  tokenStore: createSecureTokenStore(SecureStore),
  tokenKey: CUSTOMER_TOKEN_KEY,
});
