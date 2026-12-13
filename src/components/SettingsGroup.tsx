import React from "react";
import { ChevronRightIcon } from "./Icons";

export function SettingsSection({
  caption,
  children,
}: {
  caption?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="settings-section">
      {caption && <h2 className="section-caption">{caption}</h2>}
      <div className="settings-group">{children}</div>
    </section>
  );
}

interface SettingsRowProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  control: React.ReactNode;
}

export function SettingsRow({ icon, title, description, control }: SettingsRowProps) {
  return (
    <div className="settings-row">
      <div className="row-leading">
        {icon && <span className="row-tile">{icon}</span>}
        <div className="row-copy">
          <div className="row-title">{title}</div>
          {description && <div className="row-desc">{description}</div>}
        </div>
      </div>
      <div className="row-trailing">{control}</div>
    </div>
  );
}

interface LinkRowProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  meta?: string;
  onClick: () => void;
}

export function LinkRow({ icon, title, description, meta, onClick }: LinkRowProps) {
  return (
    <button type="button" className="link-row" onClick={onClick}>
      <div className="row-leading">
        {icon && <span className="row-tile">{icon}</span>}
        <div className="row-copy">
          <div className="row-title">{title}</div>
          {description && <div className="row-desc">{description}</div>}
        </div>
      </div>
      <div className="row-trailing">
        {meta && <span className="muted-meta">{meta}</span>}
        <ChevronRightIcon className="chevron" />
      </div>
    </button>
  );
}
