import { Suspense } from "react";
import { connection } from "next/server";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

/** Rendered per request, so the sandbox copy (SANDBOX=1 at run time, same build) can say what it is. */
async function Login() {
  await connection();
  return <LoginForm sandbox={process.env.SANDBOX === "1"} />;
}
