import { useState } from "react";
import { Download, FileJson } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { downloadFromApi, fhirFilename } from "../../lib/download";
import { Alert, Button, Card, Select } from "../../components/ui";

// Labels live under `patient:fhir.types.<value>`.
const TYPES = ["all", "prescriptions", "reports", "consultations", "wellness"];

// "Download my records" as a FHIR R4 file in India's ABDM format.
export const FhirExportCard = () => {
    const { t } = useTranslation("patient");
    const [type, setType] = useState("all");
    const download = useMutation({
        mutationFn: () =>
            downloadFromApi(`/fhir/patients/me/bundle?type=${type}`, fhirFilename(`my-health-records-${type}`)),
    });

    return (
        <Card title={<span className="row"><FileJson size={18} aria-hidden /> {t("fhir.title")}</span>}>
            <div className="stack">
                <p className="muted">{t("fhir.intro")}</p>
                <div className="row" style={{ alignItems: "flex-end" }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                        <Select
                            label={t("fhir.include")}
                            options={TYPES.map((value) => ({ value, label: t(`fhir.types.${value}`) }))}
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                        />
                    </div>
                    <Button variant="secondary" loading={download.isPending} onClick={() => download.mutate()}>
                        <Download size={16} aria-hidden /> {t("common:actions.download")}
                    </Button>
                </div>
                {download.isError && (
                    <Alert tone="danger" title={t("fhir.failed")}>{download.error.message}</Alert>
                )}
                {download.isSuccess && <Alert tone="success" title={t("fhir.started")} />}
            </div>
        </Card>
    );
};
