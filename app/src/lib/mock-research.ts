/**
 * Programmes de recherche de la démo (sans Supabase) : de VRAIES pages du registre, lues le
 * 26/10/2026 par `research_programs.py` (le modèle cite, le code vérifie et lit), et
 * l'éligibilité calculée par `scoring/eligibility.py` pour le profil de la démo (EPFL, master,
 * nationalité française). Notes d'intérêt : valeurs de démo. Régénérer : docs/recherche/RAPPORT.md.
 */
import type { Eligibility } from "./eligibility";
import { isoDate, isoDateTime } from "./mock-data";
import { parseResearch, type ProgramView } from "./research";

interface Raw {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  deadline: string | null;
  startsAt: string | null;
  endsAt: string | null;
  score: number;
  requirements: unknown;
  eligibility: Omit<Eligibility, "checkedAt">;
}

const RAW: Raw[] = [
  {
    "id": "rp-001",
    "title": "ETH Student Summer Research Fellowship (SSRF)",
    "company": "ETH Zurich",
    "location": "Zurich, Suisse",
    "url": "https://inf.ethz.ch/studies/summer-research-fellowship/how-to-apply.html",
    "description": "ETH Student Summer Research Fellowship (SSRF) — ETH Zurich, Zurich, Suisse.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : IA, apprentissage automatique, informatique, robotique, systèmes.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": "2026-12-16",
    "startsAt": "2027-07-02",
    "endsAt": "2027-08-27",
    "score": 90,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "ffa3adfd542cbbab",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": {
          "date": "2026-12-16",
          "quote": "1st November – 16 December 2026 at 13:00 (Central European Time)."
        },
        "period": {
          "starts": "2027-07-02",
          "ends": "2027-08-27",
          "weeks": null,
          "quote": "The programme will take place from 2nd July – 27 August 2027."
        },
        "funding": {
          "value": "stipend",
          "quote": "Fellows will receive a stipend of CHF 4,000 to cover housing and living expenses."
        },
        "academic": [
          {
            "kind": "cv",
            "quote": "Your CV in English. Please use the external page Europass format."
          },
          {
            "kind": "transcript",
            "quote": "Official academic transcript from your home university in English, German, French, or Italian."
          },
          {
            "kind": "statement",
            "quote": "Letter of motivation/personal statement (max 1 page) in English."
          }
        ],
        "conditions": [
          {
            "kind": "study_level",
            "quote": "You are enrolled in a study programme (bachelor or master) in computer science or a closely related field (e.g., electrical engineering, mathematics, physics)",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": false
          },
          {
            "kind": "study_year",
            "quote": "You will have completed two years of study by start of the programme (master students naturally satisfy this condition)",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": 2,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "a_risque",
      "gaps": [
        {
          "requirement": "Ouvert aux étudiants d'autres universités ?",
          "status": "partiel",
          "level": "a_risque",
          "quote": "",
          "note": "la page ne le dit pas : à vérifier"
        },
        {
          "requirement": "Niveau d'études : bachelor ou master",
          "status": "acquis",
          "level": "ok",
          "quote": "You are enrolled in a study programme (bachelor or master) in computer science or a closely related field (e.g., electrical engineering, mathematics, physics)",
          "note": "toi : master"
        },
        {
          "requirement": "Année d'études : 2e année au moins",
          "status": "acquis",
          "level": "ok",
          "quote": "You will have completed two years of study by start of the programme (master students naturally satisfy this condition)",
          "note": "toi : master, 2e année"
        }
      ]
    }
  },
  {
    "id": "rp-002",
    "title": "CERN Summer Student Programme (Summer Studentship)",
    "company": "CERN",
    "location": "Meyrin, Suisse",
    "url": "https://careers.cern/programmes/summer-studentship/",
    "description": "CERN Summer Student Programme (Summer Studentship) — CERN, Meyrin, Suisse.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : physique, informatique, ingénierie, mathématiques.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": null,
    "startsAt": null,
    "endsAt": null,
    "score": 78,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "ce6d2077acde8991",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": null,
        "period": {
          "starts": null,
          "ends": null,
          "weeks": 8,
          "quote": "A contract of association of 8 to 13 weeks to work on a scientific or technical project."
        },
        "funding": {
          "value": "stipend",
          "quote": "A 94 CHF per calendar day net subsistence allowance"
        },
        "academic": [
          {
            "kind": "cv",
            "quote": "Apply with your CV (in English or French)"
          },
          {
            "kind": "recommendation_letters",
            "quote": "Add an academic reference letter"
          },
          {
            "kind": "transcript",
            "quote": "your official transcripts"
          }
        ],
        "conditions": [
          {
            "kind": "study_level",
            "quote": "you are pursuing a Bachelor’s or Master’s degree (not a PhD) in Physics, Engineering, Computer Science or Mathematics",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": true
          },
          {
            "kind": "study_year",
            "quote": "have completed at least 6 semesters of full-time university studies in one of these fields",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": 3,
            "year_min_sure": 4,
            "year_max": null,
            "levels": [],
            "readable": true
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "a_risque",
      "gaps": [
        {
          "requirement": "Ouvert aux étudiants d'autres universités ?",
          "status": "partiel",
          "level": "a_risque",
          "quote": "",
          "note": "la page ne le dit pas : à vérifier"
        },
        {
          "requirement": "Niveau d'études : pas de doctorat",
          "status": "acquis",
          "level": "ok",
          "quote": "you are pursuing a Bachelor’s or Master’s degree (not a PhD) in Physics, Engineering, Computer Science or Mathematics",
          "note": "toi : master"
        },
        {
          "requirement": "Année d'études : 3e année au moins",
          "status": "acquis",
          "level": "ok",
          "quote": "have completed at least 6 semesters of full-time university studies in one of these fields",
          "note": "toi : master, 2e année"
        }
      ]
    }
  },
  {
    "id": "rp-003",
    "title": "Summer@EPFL",
    "company": "EPFL",
    "location": "Lausanne, Suisse",
    "url": "https://summer.epfl.ch/",
    "description": "Summer@EPFL — EPFL, Lausanne, Suisse.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : informatique, IA, apprentissage automatique, systèmes.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": "2026-11-29",
    "startsAt": null,
    "endsAt": null,
    "score": 92,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "cfa836e1172d2936",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": {
          "date": "2026-11-29",
          "quote": "The next deadline is Sunday 29th November 2026 (23:39 AOE)"
        },
        "period": {
          "starts": null,
          "ends": null,
          "weeks": null,
          "quote": "During a period between two and three months (possibly but not necessarily including the 2nd week of July), individually agreed with the hosting lab."
        },
        "funding": {
          "value": "stipend",
          "quote": "Accepted students will receive a living allowance of CHF 1,800.- per month (pro rata to the actual duration)"
        },
        "academic": [
          {
            "kind": "cv",
            "quote": "You will need to upload a CV"
          },
          {
            "kind": "transcript",
            "quote": "all your university transcripts"
          },
          {
            "kind": "statement",
            "quote": "a letter of motivation in PDF"
          }
        ],
        "conditions": [
          {
            "kind": "open",
            "quote": "The School of Computer and Communication Sciences of the École polytechnique fédérale de Lausanne (EPFL) offers summer fellowships to international students.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_level",
            "quote": "Open to Bachelor and Master students in Computer Science, Computer Engineering, Telecommunications, or Electrical Engineering.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": false
          },
          {
            "kind": "study_level",
            "quote": "PhD students are not eligible.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": true
          },
          {
            "kind": "study_year",
            "quote": "At the time of application, applicants must be enrolled in the 2nd year Bachelor or above",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": 2,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "excluded_institution",
            "quote": "Are EPFL students eligible for this programme? No, this programme is only for students from other institutions.",
            "institutions": [
              "epfl"
            ],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "hors_cible",
      "gaps": [
        {
          "requirement": "Fermé aux étudiants de EPFL",
          "status": "manquant",
          "level": "hors_cible",
          "quote": "Are EPFL students eligible for this programme? No, this programme is only for students from other institutions.",
          "note": "toi : EPFL"
        },
        {
          "requirement": "Ouvert aux étudiants d'autres universités",
          "status": "acquis",
          "level": "ok",
          "quote": "The School of Computer and Communication Sciences of the École polytechnique fédérale de Lausanne (EPFL) offers summer fellowships to international students.",
          "note": ""
        },
        {
          "requirement": "Niveau d'études : bachelor ou master",
          "status": "acquis",
          "level": "ok",
          "quote": "Open to Bachelor and Master students in Computer Science, Computer Engineering, Telecommunications, or Electrical Engineering.",
          "note": "toi : master"
        },
        {
          "requirement": "Niveau d'études : pas de doctorat",
          "status": "acquis",
          "level": "ok",
          "quote": "PhD students are not eligible.",
          "note": "toi : master"
        },
        {
          "requirement": "Année d'études : 2e année au moins",
          "status": "acquis",
          "level": "ok",
          "quote": "At the time of application, applicants must be enrolled in the 2nd year Bachelor or above",
          "note": "toi : master, 2e année"
        }
      ]
    }
  },
  {
    "id": "rp-004",
    "title": "RISE Germany (Research Internships in Science and Engineering)",
    "company": "DAAD",
    "location": "Allemagne",
    "url": "https://www.daad.de/rise/de/rise-germany/",
    "description": "RISE Germany (Research Internships in Science and Engineering) — DAAD, Allemagne.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : informatique, physique, ingénierie, biologie, chimie.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": null,
    "startsAt": null,
    "endsAt": null,
    "score": 66,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "fcee419b7fb932d9",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": null,
        "period": {
          "starts": null,
          "ends": null,
          "weeks": null,
          "quote": "Die Praktika finden in den Sommermonaten statt"
        },
        "funding": {
          "value": "stipend",
          "quote": "Der DAAD vermittelt und unterstützt die Praktikantinnen und Praktikanten mit einem Stipendium"
        },
        "academic": [],
        "conditions": [
          {
            "kind": "citizenship",
            "quote": "RISE Germany vermittelt Forschungspraktika für nordamerikanische, britische und irische Bachelorstudierende an Hochschulen und außeruniversitären Forschungseinrichtungen in Deutschland.",
            "institutions": [],
            "names": [],
            "countries": [
              "CA",
              "GB",
              "IE",
              "US"
            ],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_level",
            "quote": "RISE Germany vermittelt Forschungspraktika für nordamerikanische, britische und irische Bachelorstudierende an Hochschulen und außeruniversitären Forschungseinrichtungen in Deutschland.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc"
            ],
            "readable": true,
            "negated": false
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "hors_cible",
      "gaps": [
        {
          "requirement": "Réservé aux ressortissants : Canada, Royaume-Uni, Irlande ou États-Unis",
          "status": "manquant",
          "level": "hors_cible",
          "quote": "RISE Germany vermittelt Forschungspraktika für nordamerikanische, britische und irische Bachelorstudierende an Hochschulen und außeruniversitären Forschungseinrichtungen in Deutschland.",
          "note": "toi : ta nationalité n'y figure pas"
        },
        {
          "requirement": "Niveau d'études : bachelor",
          "status": "manquant",
          "level": "hors_cible",
          "quote": "RISE Germany vermittelt Forschungspraktika für nordamerikanische, britische und irische Bachelorstudierende an Hochschulen und außeruniversitären Forschungseinrichtungen in Deutschland.",
          "note": "toi : master"
        },
        {
          "requirement": "Ouvert aux étudiants d'autres universités ?",
          "status": "partiel",
          "level": "a_risque",
          "quote": "",
          "note": "la page ne le dit pas : à vérifier"
        }
      ]
    }
  },
  {
    "id": "rp-005",
    "title": "Summer Undergraduate Research Fellowships (SURF)",
    "company": "Caltech",
    "location": "Pasadena, États-Unis",
    "url": "https://sfp.caltech.edu/undergraduate-research/programs/surf",
    "description": "Summer Undergraduate Research Fellowships (SURF) — Caltech, Pasadena, États-Unis.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : IA, apprentissage automatique, informatique, physique, mathématiques, ingénierie, biologie, robotique, chimie.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": null,
    "startsAt": null,
    "endsAt": null,
    "score": 84,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "d17d67c4cad08875",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": null,
        "period": {
          "starts": null,
          "ends": null,
          "weeks": 10,
          "quote": "Students carry out the work over a 10-week period during the summer"
        },
        "funding": {
          "value": "stipend",
          "quote": "In 2027, Fellows will receive an $8,354 award for the ten-week period."
        },
        "academic": [
          {
            "kind": "statement",
            "quote": "Applicants write research proposals as part of the application process"
          }
        ],
        "conditions": [
          {
            "kind": "open",
            "quote": "International students are eligible to participate in SURF on the Caltech campus.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_level",
            "quote": "Be a continuing undergraduate student",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc"
            ],
            "readable": true,
            "negated": false
          },
          {
            "kind": "excluded_institution",
            "quote": "Students from the University of Iceland or from one of the following Cambridge colleges (St. John's, St. Catherine's, Corpus Christi, or Pembroke) may only apply to SURF through the established exchange programs with these schools.",
            "institutions": [],
            "names": [
              "University of Iceland",
              "St. John's",
              "St. Catherine's",
              "Corpus Christi",
              "Pembroke"
            ],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "hors_cible",
      "gaps": [
        {
          "requirement": "Niveau d'études : bachelor",
          "status": "manquant",
          "level": "hors_cible",
          "quote": "Be a continuing undergraduate student",
          "note": "toi : master"
        },
        {
          "requirement": "Ouvert aux étudiants d'autres universités",
          "status": "acquis",
          "level": "ok",
          "quote": "International students are eligible to participate in SURF on the Caltech campus.",
          "note": ""
        },
        {
          "requirement": "Fermé aux étudiants de University of Iceland, St. John's, St. Catherine's, Corpus Christi, Pembroke",
          "status": "acquis",
          "level": "ok",
          "quote": "Students from the University of Iceland or from one of the following Cambridge colleges (St. John's, St. Catherine's, Corpus Christi, or Pembroke) may only apply to SURF through the established exchange programs with these schools.",
          "note": "toi : EPFL"
        }
      ]
    }
  },
  {
    "id": "rp-006",
    "title": "MIT Summer Research Program (MSRP)",
    "company": "MIT",
    "location": "Cambridge, États-Unis",
    "url": "https://oge.mit.edu/msrp/",
    "description": "MIT Summer Research Program (MSRP) — MIT, Cambridge, États-Unis.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : IA, apprentissage automatique, informatique, physique, mathématiques, ingénierie, biologie, robotique, systèmes, chimie, neurosciences.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": "2027-01-19",
    "startsAt": "2027-06-07",
    "endsAt": "2027-08-07",
    "score": 86,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "5e2a85266f3da9bb",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": {
          "date": "2027-01-19",
          "quote": "2027 Application Deadline: January 19, 2027 at 11:59 PM EST."
        },
        "period": {
          "starts": "2027-06-07",
          "ends": "2027-08-07",
          "weeks": null,
          "quote": "Spend your summer (June 7–August 7, 2027) conducting cutting-edge research with world-class faculty"
        },
        "funding": {
          "value": "stipend",
          "quote": "Participants receive a weekly stipend, round-trip travel, and university housing for the full nine-week program."
        },
        "academic": [
          {
            "kind": "recommendation_letters",
            "quote": "You’ll need two letters of recommendation to complete your MSRP application."
          },
          {
            "kind": "statement",
            "quote": "Personal Statement"
          },
          {
            "kind": "cv",
            "quote": "Resume or Curriculum Vitae (CV)"
          },
          {
            "kind": "transcript",
            "quote": "Unofficial Transcript(s) from all institutions attended"
          }
        ],
        "conditions": [
          {
            "kind": "excluded_institution",
            "quote": "the MIT Summer Research Program (MSRP) is only available to undergraduate students currently enrolled at U.S. institutions outside of MIT.",
            "institutions": [
              "mit"
            ],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_level",
            "quote": "only available to undergraduate students currently enrolled at U.S. institutions outside of MIT",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc"
            ],
            "readable": true,
            "negated": false
          },
          {
            "kind": "enrolled_country",
            "quote": "We only accept applications from students currently enrolled at a home institution located in the United States or its territories.",
            "institutions": [],
            "names": [],
            "countries": [
              "US"
            ],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_year",
            "quote": "Eligibility for MSRP is limited to sophomores, juniors, and non-graduating seniors who will have completed at least two academic years of college coursework by the start of the program",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": 2,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "hors_cible",
      "gaps": [
        {
          "requirement": "Niveau d'études : bachelor",
          "status": "manquant",
          "level": "hors_cible",
          "quote": "only available to undergraduate students currently enrolled at U.S. institutions outside of MIT",
          "note": "toi : master"
        },
        {
          "requirement": "Réservé aux étudiants inscrits : États-Unis",
          "status": "manquant",
          "level": "hors_cible",
          "quote": "We only accept applications from students currently enrolled at a home institution located in the United States or its territories.",
          "note": "toi : inscrit en Suisse"
        },
        {
          "requirement": "Ouvert aux étudiants d'autres universités ?",
          "status": "partiel",
          "level": "a_risque",
          "quote": "",
          "note": "la page ne le dit pas : à vérifier"
        },
        {
          "requirement": "Fermé aux étudiants de MIT",
          "status": "acquis",
          "level": "ok",
          "quote": "the MIT Summer Research Program (MSRP) is only available to undergraduate students currently enrolled at U.S. institutions outside of MIT.",
          "note": "toi : EPFL"
        },
        {
          "requirement": "Année d'études : 2e année au moins",
          "status": "acquis",
          "level": "ok",
          "quote": "Eligibility for MSRP is limited to sophomores, juniors, and non-graduating seniors who will have completed at least two academic years of college coursework by the start of the program",
          "note": "toi : master, 2e année"
        }
      ]
    }
  },
  {
    "id": "rp-007",
    "title": "Kupcinet-Getz International Summer Program",
    "company": "Weizmann Institute of Science",
    "location": "Rehovot, Israël",
    "url": "https://info.weizmann.ac.il/kupcinet-getz-international-summer-program/",
    "description": "Kupcinet-Getz International Summer Program — Weizmann Institute of Science, Rehovot, Israël.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : mathématiques, informatique, physique, chimie, biologie.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": "2027-01-20",
    "startsAt": "2027-06-16",
    "endsAt": "2027-08-12",
    "score": 74,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "2997961520be046a",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": {
          "date": "2027-01-20",
          "quote": "Application Deadline 20 January 2027"
        },
        "period": {
          "starts": "2027-06-16",
          "ends": "2027-08-12",
          "weeks": 8,
          "quote": "Program Duration: 8 weeks (16 June – 12 August 2027)"
        },
        "funding": {
          "value": "stipend",
          "quote": "Participants receive a stipend of 1,100 USD (will be paid in two instalments)"
        },
        "academic": [
          {
            "kind": "cv",
            "quote": "Your CV. If applicable, please include information about previous experience in research, and list any publications that you may have authored."
          },
          {
            "kind": "transcript",
            "quote": "An official, authorized transcript with current grades."
          },
          {
            "kind": "statement",
            "quote": "Letter of motivation, up to one page in length."
          },
          {
            "kind": "recommendation_letters",
            "quote": "Applicants for this program must provide at least one letter of recommendation, which must be uploaded directly to our online system by the recommender."
          }
        ],
        "conditions": [
          {
            "kind": "open",
            "quote": "The Kupcinet-Getz International Summer Program welcomes applications from all qualified students, regardless of religion, race, color, national origin, age, disability, or gender.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_level",
            "quote": "You are currently a bachelor or a master’s student (not PhD) in the Physical Sciences, Chemical Sciences, Life Sciences, Mathematics or Computer Science, after completing the first year of your studies.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": true
          },
          {
            "kind": "study_year",
            "quote": "after completing the first year of your studies",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": 1,
            "year_min_sure": 2,
            "year_max": null,
            "levels": [],
            "readable": true
          }
        ],
        "dropped": []
      }
    },
    "eligibility": {
      "verdict": "ok",
      "gaps": [
        {
          "requirement": "Ouvert aux étudiants d'autres universités",
          "status": "acquis",
          "level": "ok",
          "quote": "The Kupcinet-Getz International Summer Program welcomes applications from all qualified students, regardless of religion, race, color, national origin, age, disability, or gender.",
          "note": ""
        },
        {
          "requirement": "Niveau d'études : pas de doctorat",
          "status": "acquis",
          "level": "ok",
          "quote": "You are currently a bachelor or a master’s student (not PhD) in the Physical Sciences, Chemical Sciences, Life Sciences, Mathematics or Computer Science, after completing the first year of your studies.",
          "note": "toi : master"
        },
        {
          "requirement": "Année d'études : 1re année au moins",
          "status": "acquis",
          "level": "ok",
          "quote": "after completing the first year of your studies",
          "note": "toi : master, 2e année"
        }
      ]
    }
  },
  {
    "id": "rp-008",
    "title": "Research Internship Program",
    "company": "OIST",
    "location": "Onna, Japon",
    "url": "https://www.oist.jp/admissions/research-internship/apply-research-internship",
    "description": "Research Internship Program — OIST, Onna, Japon.\nProgramme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\nDomaines : physique, chimie, mathématiques, informatique, biologie, neurosciences.\nLa date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la page officielle et cités dans la fiche, avec le lien vers la page.",
    "deadline": null,
    "startsAt": "2027-04-01",
    "endsAt": "2027-09-30",
    "score": 71,
    "requirements": {
      "research": {
        "v": 1,
        "text_hash": "f247b27f474ee5a4",
        "read_at": "2026-10-26T12:00:00+00:00",
        "deadline": {
          "date": null,
          "quote": "October 15, 2026, 23:59 (JST UTC+9)",
          "past": "2026-10-15"
        },
        "period": {
          "starts": "2027-04-01",
          "ends": "2027-09-30",
          "weeks": null,
          "quote": "Between April 1, 2027 - September 30, 2027"
        },
        "funding": null,
        "academic": [
          {
            "kind": "transcript",
            "quote": "Scanned copies of your current academic transcript and any other transcript from your past degree (BSc, MSc, etc.) along with completed diploma (BSc, MSc, etc.) in PDF format."
          },
          {
            "kind": "cv",
            "quote": "Please provide a current CV summarizing your academic background, research experience, skills, and accomplishments."
          },
          {
            "kind": "recommendation_letters",
            "quote": "Applicants must submit 1 to 3 letters of recommendation in English from professorial-level faculty who know you and can describe your academic potential as a researcher."
          }
        ],
        "conditions": [
          {
            "kind": "open",
            "quote": "Those who are currently enrolled in their last two years of a bachelor's degree, enrolled in any year of a master's degree in universities, colleges, junior colleges, and vocational schools in Japan or overseas, or those who have graduated with a bachelor's or master's degree, are eligible to apply for the Research Internship at OIST.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [],
            "readable": true
          },
          {
            "kind": "study_level",
            "quote": "Those who are currently enrolled in their last two years of a bachelor's degree, enrolled in any year of a master's degree in universities, colleges, junior colleges, and vocational schools in Japan or overseas, or those who have graduated with a bachelor's or master's degree, are eligible to apply for the Research Internship at OIST.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": false
          },
          {
            "kind": "study_level",
            "quote": "If you will be in your final two years of a bachelor's degree by the start of the proposed internship duration, you are also eligible to apply.",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc"
            ],
            "readable": true,
            "negated": false
          },
          {
            "kind": "study_level",
            "quote": "Current or graduated PhD students are not eligible",
            "institutions": [],
            "names": [],
            "countries": [],
            "residents": false,
            "year_min": null,
            "year_min_sure": null,
            "year_max": null,
            "levels": [
              "bsc",
              "msc"
            ],
            "readable": true,
            "negated": true
          }
        ],
        "dropped": [
          "academic statement : citation introuvable ou hors sujet"
        ]
      }
    },
    "eligibility": {
      "verdict": "ok",
      "gaps": [
        {
          "requirement": "Ouvert aux étudiants d'autres universités",
          "status": "acquis",
          "level": "ok",
          "quote": "Those who are currently enrolled in their last two years of a bachelor's degree, enrolled in any year of a master's degree in universities, colleges, junior colleges, and vocational schools in Japan or overseas, or those who have graduated with a bachelor's or master's degree, are eligible to apply for the Research Internship at OIST.",
          "note": ""
        },
        {
          "requirement": "Niveau d'études : bachelor ou master",
          "status": "acquis",
          "level": "ok",
          "quote": "Those who are currently enrolled in their last two years of a bachelor's degree, enrolled in any year of a master's degree in universities, colleges, junior colleges, and vocational schools in Japan or overseas, or those who have graduated with a bachelor's or master's degree, are eligible to apply for the Research Internship at OIST.",
          "note": "toi : master"
        },
        {
          "requirement": "Niveau d'études : bachelor",
          "status": "acquis",
          "level": "ok",
          "quote": "If you will be in your final two years of a bachelor's degree by the start of the proposed internship duration, you are also eligible to apply.",
          "note": "toi : master (admis par une autre phrase de la page)"
        },
        {
          "requirement": "Niveau d'études : pas de doctorat",
          "status": "acquis",
          "level": "ok",
          "quote": "Current or graduated PhD students are not eligible",
          "note": "toi : master"
        }
      ]
    }
  }
];

export const MOCK_RESEARCH_PROGRAMS: ProgramView[] = RAW.map((r) => ({
  opportunity: {
    id: r.id,
    space: "programmes",
    kind: "research_program",
    title: r.title,
    company: r.company,
    companyDomain: null,
    location: r.location,
    remote: false,
    url: r.url,
    description: r.description,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:research",
    postedAt: isoDate(-3),
    deadline: r.deadline,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    score: r.score,
    scoreReason: "Programme de recherche dans tes domaines (note de démo).",
    scrapedAt: isoDateTime(-3),
  },
  facts: parseResearch(r.requirements),
  eligibility: { ...r.eligibility, checkedAt: isoDate(-1) } as Eligibility,
}));
