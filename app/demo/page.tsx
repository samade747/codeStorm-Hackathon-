import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { isDemo } from "@/lib/db";
import { TOUR } from "@/lib/tour";
import { demoLoginAction } from "../actions";

export const metadata = { title: "See every feature" };

export default function Demo() {
  if (!isDemo()) notFound();
  return (
    <div className="tour">
      <h1>See every feature</h1>
      <p>Press anything below to open it. You are logged in as that person at once. All people and hospitals here are invented.</p>
      {TOUR.map(({ title, as, steps }) => (
        <section key={title} className="panel">
          <h2>{title}</h2>
          {as ? (
            <ActionForm action={demoLoginAction} className="demo">
              <input type="hidden" name="email" value={as} />
              {steps.map(([path, name, what]) => (
                <button key={path} name="to" value={path}><strong>{name}</strong><span>{what}</span></button>
              ))}
            </ActionForm>
          ) : (
            <div className="demo">
              {steps.map(([path, name, what]) => <Link key={path} href={path}><strong>{name}</strong><span>{what}</span></Link>)}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
