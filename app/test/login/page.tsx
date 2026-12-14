import type { Metadata } from "next";
import { Suspense } from "react";
import LoginForm from "./LoginForm";

export const metadata: Metadata = {
  title: "Function Edit · Photo test",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <main className="page login">
      <p className="wordmark">
        Function <em>Edit</em>
      </p>
      <h1>Photo test</h1>
      <p className="muted">This part of Function Edit is private. Enter the password to continue.</p>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
