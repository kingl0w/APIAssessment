const API_KEY = "ak_ebf61a072050832916070ae65ee3f2037fc512458bea2827";
const BASE_URL = "https://assessment.ksensetech.com/api";
const HEADERS = { "x-api-key": API_KEY };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function toNum(value: any): number | null {
  if (value == null || value === "") return null;
  const num = typeof value === "string" ? parseFloat(value.trim()) : value;
  return typeof num === "number" && !isNaN(num) ? num : null;
}

export function getPatientId(patient: any): string | null {
  const id = patient.patient_id ?? patient.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

async function fetchJSON(url: string, options: RequestInit = {}, retries = 5, backoff = 1000): Promise<any> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);

      if (res.status === 429 || res.status === 500 || res.status === 503) {
        console.log(`Status ${res.status} on attempt ${attempt}. Retrying in ${backoff}ms...`);
        await sleep(backoff);
        backoff *= 2;
        continue;
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(backoff);
      backoff *= 2;
    }
  }
}

async function fetchAllPatients(): Promise<any[]> {
  const fetchPage = (page: number) =>
    fetchJSON(`${BASE_URL}/patients?page=${page}&limit=20`, { headers: HEADERS });

  const firstPage = await fetchPage(1);
  const patients = [...(firstPage.data ?? firstPage.patients ?? [])];
  const totalPages = firstPage.pagination?.totalPages ?? 1;
  console.log(`Total pages: ${totalPages}`);

  //fetch remaining pages in small batches so rate limiting is minimized
  for (let i = 2; i <= totalPages; i += 3) {
    const batch: Promise<any>[] = [];
    for (let p = i; p < i + 3 && p <= totalPages; p++) {
      batch.push(fetchPage(p));
    }

    const results = await Promise.all(batch);
    for (const result of results) {
      patients.push(...(result.data ?? result.patients ?? []));
    }

    if (i + 3 <= totalPages) await sleep(200);
  }

  console.log(`Fetched ${patients.length} patients`);
  return patients;
}

export function scoreBP(value: any): { score: number; invalid: boolean } {
  if (!value || typeof value !== "string") return { score: 0, invalid: true };

  const match = value.trim().match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
  if (!match) return { score: 0, invalid: true };

  const systolic = +match[1];
  const diastolic = +match[2];

  //use the higher risk stage if systolic and diastolic disagree
  if (systolic >= 140 || diastolic >= 90) return { score: 3, invalid: false };
  if (systolic >= 130 || diastolic >= 80) return { score: 2, invalid: false };
  if (systolic >= 120) return { score: 1, invalid: false };
  return { score: 0, invalid: false };
}

export function scoreTemp(value: any): { score: number; invalid: boolean } {
  const temp = toNum(value);
  if (temp === null) return { score: 0, invalid: true };

  if (temp >= 101) return { score: 2, invalid: false };
  if (temp >= 99.6) return { score: 1, invalid: false };
  return { score: 0, invalid: false };
}

export function scoreAge(value: any): { score: number; invalid: boolean } {
  const age = toNum(value);
  if (age === null) return { score: 0, invalid: true };

  if (age > 65) return { score: 2, invalid: false };
  if (age >= 40) return { score: 1, invalid: false };
  return { score: 0, invalid: false };
}

export function processPatients(patients: any[]) {
  const highRisk: string[] = [];
  const fever: string[] = [];
  const dataQuality: string[] = [];
  const seen = new Set<string>();

  for (const patient of patients) {
    const id = getPatientId(patient);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const bp = scoreBP(patient.blood_pressure ?? patient.bp);
    const temp = scoreTemp(patient.temperature ?? patient.temp);
    const age = scoreAge(patient.age);

    if (bp.invalid || temp.invalid || age.invalid) dataQuality.push(id);
    if (bp.score + temp.score + age.score >= 4) highRisk.push(id);
    if (temp.score >= 1) fever.push(id);
  }

  return {
    high_risk_patients: highRisk,
    fever_patients: fever,
    data_quality_issues: dataQuality,
  };
}

async function main() {
  const patients = await fetchAllPatients();
  const payload = processPatients(patients);

  console.log(`High Risk: ${payload.high_risk_patients.length}`);
  console.log(`Fever: ${payload.fever_patients.length}`);
  console.log(`Data Quality: ${payload.data_quality_issues.length}`);
  console.log("Submitting:", JSON.stringify(payload, null, 2));

  const res = await fetchJSON(`${BASE_URL}/submit-assessment`, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  console.log("Response:", JSON.stringify(res, null, 2));
}

main().catch(console.error);
