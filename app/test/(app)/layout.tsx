import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";

export const metadata: Metadata = {
  title: "Function Edit · Photo test",
  robots: { index: false, follow: false },
};

/** The password-protected photo test app, with its bottom navigation. */
export default function TestLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <main className="page">{children}</main>
      <BottomNav />
    </>
  );
}
