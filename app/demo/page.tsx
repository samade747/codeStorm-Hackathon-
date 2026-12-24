import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { isDemo } from "@/lib/db";
import { STORY_STEPS, TOUR } from "@/lib/tour";
import { demoLoginAction } from "../actions";

export const generateMetadata = titled("See every feature");

export default async function Demo() {
  const tr = await getSay();
  if (!isDemo()) notFound();
  return tr(
    <div className="tour">
      <h1>See every feature</h1>
      <p>Press anything to open it. You are logged in as that person at once. All people and hospitals here are invented.</p>
      <section className="panel">
        <h2>Start here: follow one patient</h2>
        <p>Five steps, about three minutes. Come back to this page after each one, through the yellow bar.</p>
        <ol className="story">{STORY_STEPS.map(([as, path, name, what]) => (
          <li key={name}><ActionForm action={demoLoginAction} className="demo">
            <input type="hidden" name="email" value={as} />
            <button name="to" value={path}><strong>{name}</strong><span>{what}</span></button>
          </ActionForm></li>
        ))}</ol>
      </section>
      <h2>Or open any feature</h2>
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
