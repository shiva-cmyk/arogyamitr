import { FileJson } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { downloadFromApi, fhirFilename } from "../../lib/download";
import { Button } from "../../components/ui";

// Downloads the parts of this patient's record the doctor has consent for,
// as FHIR R4 (ABDM format). The server logs the export in the patient's
// access history.
export const FhirExportButton = ({ patientId }) => {
    const { t } = useTranslation("doctor");
    const exportRecord = useMutation({
        mutationFn: () =>
            downloadFromApi(`/fhir/doctors/patients/${patientId}/bundle?type=all`, fhirFilename("patient-record")),
    });

    return (
        <div className="stack-sm" style={{ alignItems: "flex-end" }}>
            <Button variant="secondary" size="sm" loading={exportRecord.isPending} onClick={() => exportRecord.mutate()}>
                <FileJson size={16} aria-hidden /> {t("record.exportFhir")}
            </Button>
            {exportRecord.isError && (
                <span role="alert" className="error" style={{ color: "var(--danger-600)" }}>
                    {exportRecord.error.message}
                </span>
            )}
        </div>
    );
};
