import { ContextHelp } from "./ContextHelp";
import type { ReactNode } from "react";

export function PageHeading({ eyebrow, title, description, action, tourSection }: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  // Guided-tour anchor: the assistant highlights this heading, so the
  // card explains exactly the section title the user sees.
  tourSection?: string;
}) {
  return (
    <div className="page-heading" data-tour-section={tourSection}>
      <div>
        {eyebrow && <div className="eyebrow page-eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <ContextHelp label={typeof title === "string" ? title : "Timeax"}>{description}</ContextHelp>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </div>
  );
}
