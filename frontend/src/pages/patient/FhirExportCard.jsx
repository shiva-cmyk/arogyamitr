import { useState } from "react";
import { Download, FileJson } from "lucide-react";
import { useMutation } from "@tanstack/react-query";

import { downloadFromApi, fhirFilename } from "../../lib/download";
import { Alert, Button, Card, Select } from "../../components/ui";

const TYPES = [
    { value: "all", label: "Everything" },
    { value: "prescriptions", label: "Prescriptions" },
    { value: "reports", label: "Lab and scan reports" },
    { value: "consultations", label: "Consultations" },
    { value: "wellness", label: "Vitals (last 30 days)" },
];

// "Download my records" as a FHIR R4 file in India's ABDM format.
export const FhirExportCard = () => {
    const [type, setType] = useState("all");
    const download = useMutation({
        mutationFn: () =>
            downloadFromApi(`/fhir/patients/me/bundle?type=${type}`, fhirFilename(`my-health-records-${type}`)),
    });

    return (
        <Card title={<span className="row"><FileJson size={18} aria-hidden /> Download my records (FHIR)</span>}>
            <div className="stack">
                <p className="muted">
                    Get a copy of your records in FHIR R4, the format India's national health
                    system (ABDM) uses. You can keep it or give it to another hospital or app.
                    The file contains your health information, so store it safely.
                </p>
                <div className="row" style={{ alignItems: "flex-end" }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                        <Select
                            label="What to include"
                            options={TYPES}
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                        />
                    </div>
                    <Button variant="secondary" loading={download.isPending} onClick={() => download.mutate()}>
                        <Download size={16} aria-hidden /> Download
                    </Button>
                </div>
                {download.isError && (
                    <Alert tone="danger" title="Couldn't download your records">{download.error.message}</Alert>
                )}
                {download.isSuccess && <Alert tone="success" title="Download started" />}
            </div>
        </Card>
    );
};
