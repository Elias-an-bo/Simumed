export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
}) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      {eyebrow && <p className="mb-2 text-[15px] font-semibold text-brand">{eyebrow}</p>}
      <h2 className="type-wide text-[28px] sm:text-[36px]">{title}</h2>
      {description && <p className="mt-3 text-[17px] text-muted">{description}</p>}
    </div>
  );
}
