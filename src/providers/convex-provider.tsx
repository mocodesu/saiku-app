 
import { ConvexProvider, ConvexReactClient } from "convex/react";
import type { ReactNode } from "react";

const convexKey = process.env.EXPO_PUBLIC_CONVEX_URL!;

if (!convexKey) {
  throw new Error(
    "Missing Convex URL. Please set EXPO_PUBLIC_CONVEX_URL in your .env.local file.",
  );
}

export const convex = new ConvexReactClient(convexKey, {
  initialAuthTokenReuse: true,
  unsavedChangesWarning: false,
});

const AppConvexProvider = ({ children }: { children: ReactNode }) => {
  return (
    <ConvexProvider client={convex}>
      {children}
    </ConvexProvider>
  );
};

export default AppConvexProvider;
