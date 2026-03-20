import { expect, test, describe } from "bun:test";
import { scoreBP, scoreTemp, scoreAge, toNum, getPatientId, processPatients } from "./main";

describe("toNum", () => {
  test("parses numbers and strings", () => {
    expect(toNum(42)).toBe(42);
    expect(toNum("99.6")).toBe(99.6);
    expect(toNum(" 101.5 ")).toBe(101.5);
  });

  test("returns null for junk", () => {
    expect(toNum(null)).toBeNull();
    expect(toNum("")).toBeNull();
    expect(toNum("abc")).toBeNull();
  });
});

describe("scoreBP", () => {
  test("each stage scores correctly", () => {
    expect(scoreBP("110/70").score).toBe(0);  
    expect(scoreBP("120/79").score).toBe(1); 
    expect(scoreBP("130/70").score).toBe(2);  
    expect(scoreBP("140/70").score).toBe(3);  
  });

  test("diastolic can bump the stage up", () => {
    expect(scoreBP("125/85").score).toBe(2);
    expect(scoreBP("115/90").score).toBe(3);
  });

  test("handles whitespace in the value", () => {
    expect(scoreBP("120 / 80").score).toBe(2);
    expect(scoreBP(" 140/90 ").score).toBe(3);
  });

  test("invalid formats", () => {
    expect(scoreBP(null).invalid).toBe(true);
    expect(scoreBP("150/").invalid).toBe(true);
    expect(scoreBP("INVALID").invalid).toBe(true);
    expect(scoreBP("N/A").invalid).toBe(true);
    expect(scoreBP(120).invalid).toBe(true);
  });
});

describe("scoreTemp", () => {
  test("fever thresholds", () => {
    expect(scoreTemp(99.5).score).toBe(0);
    expect(scoreTemp(99.6).score).toBe(1);
    expect(scoreTemp(100.9).score).toBe(1);
    expect(scoreTemp(101.0).score).toBe(2);
  });

  test("works with string input", () => {
    expect(scoreTemp("99.8").score).toBe(1);
    expect(scoreTemp(" 101.5 ").score).toBe(2);
  });

  test("invalid input", () => {
    expect(scoreTemp(null).invalid).toBe(true);
    expect(scoreTemp("TEMP_ERROR").invalid).toBe(true);
  });
});

describe("scoreAge", () => {
  test("age brackets", () => {
    expect(scoreAge(25).score).toBe(0);   
    expect(scoreAge(40).score).toBe(1);  
    expect(scoreAge(65).score).toBe(1);  
    expect(scoreAge(66).score).toBe(2);   
  });

  test("handles strings", () => {
    expect(scoreAge("45").score).toBe(1);
    expect(scoreAge("70").score).toBe(2);
  });

  test("invalid input", () => {
    expect(scoreAge(null).invalid).toBe(true);
    expect(scoreAge("fifty-three").invalid).toBe(true);
  });
});

describe("getPatientId", () => {
  test("prefers patient_id, falls back to id", () => {
    expect(getPatientId({ patient_id: "P1" })).toBe("P1");
    expect(getPatientId({ id: "P2" })).toBe("P2");
    expect(getPatientId({ patient_id: "P1", id: "P2" })).toBe("P1");
  });

  test("returns null when missing", () => {
    expect(getPatientId({})).toBeNull();
    expect(getPatientId({ patient_id: "" })).toBeNull();
  });
});

describe("processPatients", () => {
  test("healthy patient gets no flags", () => {
    const result = processPatients([{ patient_id: "P1", blood_pressure: "110/70", temperature: 98.6, age: 30 }]);
    expect(result.high_risk_patients).toEqual([]);
    expect(result.fever_patients).toEqual([]);
    expect(result.data_quality_issues).toEqual([]);
  });

  test("score of exactly 4 is high risk, 3 is not", () => {
    // 3 + 1 + 0 = 4
    const atFour = processPatients([{ patient_id: "P1", blood_pressure: "140/90", temperature: 99.8, age: 30 }]);
    expect(atFour.high_risk_patients).toEqual(["P1"]);

    // 3 + 0 + 0 = 3
    const atThree = processPatients([{ patient_id: "P2", blood_pressure: "140/90", temperature: 98.6, age: 30 }]);
    expect(atThree.high_risk_patients).toEqual([]);
  });

  test("bad data gets flagged as quality issue", () => {
    const result = processPatients([
      { patient_id: "P1", temperature: 98.6, age: 45 },  
      { patient_id: "P2", blood_pressure: "120/80", temperature: "TEMP_ERROR", age: 45 },
    ]);
    expect(result.data_quality_issues.sort()).toEqual(["P1", "P2"]);
  });

  test("uses fallback field names", () => {
    const result = processPatients([{ id: "P7", bp: "140/90", temp: 101.0, age: 70 }]);
    expect(result.high_risk_patients).toEqual(["P7"]);
    expect(result.fever_patients).toEqual(["P7"]);
  });

  test("deduplicates by patient id", () => {
    const dupe = { patient_id: "P1", blood_pressure: "160/95", temperature: 101.5, age: 70 };
    const result = processPatients([dupe, dupe]);
    expect(result.high_risk_patients).toEqual(["P1"]);
    expect(result.fever_patients).toEqual(["P1"]);
  });

  test("mixed batch classifies correctly", () => {
    const patients = [
      { patient_id: "A", blood_pressure: "110/70", temperature: 98.6, age: 30 },   
      { patient_id: "B", blood_pressure: "140/90", temperature: 99.8, age: 50 },   
      { patient_id: "C", blood_pressure: "INVALID", temperature: 101.0, age: 70 }, 
      { patient_id: "D", blood_pressure: "120/75", temperature: 99.6, age: 66 },   
    ];
    const result = processPatients(patients);
    expect(result.high_risk_patients.sort()).toEqual(["B", "C", "D"]);
    expect(result.fever_patients.sort()).toEqual(["B", "C", "D"]);
    expect(result.data_quality_issues).toEqual(["C"]);
  });
});
