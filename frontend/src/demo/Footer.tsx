import { useI18n } from "../i18n/I18n";
import { resetDemo } from "./api";

export function DemoFooter() {
  const { t } = useI18n();
  return (
    <p>
      {t.demo.footer}{" "}
      <button
        type="button"
        className="link-button"
        onClick={() => {
          resetDemo();
          window.location.reload();
        }}
      >
        {t.demo.restore}
      </button>
    </p>
  );
}
