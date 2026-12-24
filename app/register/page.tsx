import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/RegisterForm";
import { currentUser } from "@/lib/auth";
import { today } from "@/lib/blood";
import { countryOptions, currencyOptions } from "@/lib/places";

export const metadata = { title: "Create an account" };

export default async function Register({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  if (await currentUser()) redirect("/dashboard");
  const { role = "donor" } = await searchParams;
  return (
    <div className="medium">
      <h1>Create an account</h1>
      <RegisterForm key={role} countries={countryOptions()} currencies={currencyOptions()} today={today()} initial={role} />
      <p>Already registered? <Link href="/login">Sign in</Link></p>
    </div>
  );
}
