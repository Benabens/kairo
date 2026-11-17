/**
 * Questions vues en vrai — DONNÉES (format et règles : `../real-questions.ts`). Recherche du
 * 16/11/2026 : chaque citation a été relue sur la page source (page entière, pas un extrait de
 * moteur) ; les titres LeetCode, adresses et difficultés vérifiés sur la page du problème. Le
 * résumé est dans nos mots ; l'énoncé se lit sur la plateforme. Écartés : agrégateurs « par
 * entreprise » sans retour de candidat attaché (prachub, leakcode, trueinterview…), contenus générés.
 * Point72 : aucun retour de première main utilisable trouvé.
 */
import type { RealQuestion } from "../real-questions";

export const REAL_QUESTIONS_DATA: RealQuestion[] = [
  {
    key: "shuffle-an-array",
    space: "code",
    title: "Shuffle an Array",
    summary:
      "Concevoir une structure qui mélange un tableau de façon à ce que toutes les permutations soient équiprobables (type Fisher-Yates).",
    skills: ["algorithms", "probability"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/shuffle-an-array/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label:
            "Wall Street Oasis — Detailed In-Person Jane Street Interview (Software Engineer)",
          url: "https://www.wallstreetoasis.com/forum/off-topic/detailed-in-person-jane-street-interview-software-engineer",
          checkedOn: "2026-11-16",
          quote:
            "Compute a random permutation so that each permutation is equally probable.",
        },
      },
    ],
  },
  {
    key: "supermarket-checkout-custom-oa-problem",
    space: "code",
    title: "Supermarket Checkout (custom OA problem)",
    summary:
      "Suivre des clients qui entrent, changent le contenu de leur panier puis quittent plusieurs files de caisse selon des règles de priorité précises.",
    skills: ["data-structures", "algorithms"],
    platform: null,
    seenAt: [
      {
        company: "Optiver",
        source: {
          label: 'Medium — "Optiver software engineer test-2024" (noinsights)',
          url: "https://noinsights.medium.com/optiver-software-engineer-test-2024-c51cb8c14d61",
          checkedOn: "2026-11-16",
          quote:
            "A supermarket has many customers entering and exiting at various points.",
        },
      },
    ],
  },
  {
    key: "lion-exhibition-custom-oa-problem",
    space: "code",
    title: "Lion Exhibition (custom OA problem)",
    summary:
      "Reconstituer l'ordre d'entrée et de sortie de lions dans un stand d'exposition à partir d'un planning partiellement connu.",
    skills: ["data-structures", "algorithms"],
    platform: null,
    seenAt: [
      {
        company: "Optiver",
        source: {
          label: 'Medium — "Optiver software engineer test-2024" (noinsights)',
          url: "https://noinsights.medium.com/optiver-software-engineer-test-2024-c51cb8c14d61",
          checkedOn: "2026-11-16",
          quote:
            "As a lion trainer you are taking part in an international lion exhibition.",
        },
      },
    ],
  },
  {
    key: "design-a-stack-with-increment-operation",
    space: "code",
    title: "Design a Stack With Increment Operation",
    summary:
      "Concevoir une pile qui permet d'incrémenter d'une valeur donnée les k éléments situés au fond de la pile.",
    skills: ["data-structures", "algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/design-a-stack-with-increment-operation/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading, Software Engineer (New Grad)",
          url: "https://www.glassdoor.sg/Interview/One-medium-leetcode-question-stack-with-increment-last-x-elements-by-k-and-one-hard-question-knight-positions-with-bisho-QTN_4753400.htm",
          checkedOn: "2026-11-16",
          quote:
            "One medium leetcode question (stack with increment last x elements by k)",
        },
      },
    ],
  },
  {
    key: "knight-s-shortest-path-with-a-blocking-bishop-custom-problem",
    space: "code",
    title: "Knight's shortest path with a blocking bishop (custom problem)",
    summary:
      "Calculer le plus court déplacement d'un cavalier sur un échiquier alors qu'un fou occupe et bloque certaines cases.",
    skills: ["algorithms"],
    platform: null,
    difficulty: "hard",
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading, Software Engineer (New Grad)",
          url: "https://www.glassdoor.sg/Interview/One-medium-leetcode-question-stack-with-increment-last-x-elements-by-k-and-one-hard-question-knight-positions-with-bisho-QTN_4753400.htm",
          checkedOn: "2026-11-16",
          quote: "one hard question (knight positions with bishop)",
        },
      },
    ],
  },
  {
    key: "word-ladder",
    space: "code",
    title: "Word Ladder",
    summary:
      "Trouver la longueur de la plus courte séquence de transformations d'un mot à un autre en changeant une seule lettre à chaque étape.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/word-ladder/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Jointaro — Citadel SWE Intern Interview, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/citadel/experiences/swe-intern-united-states-november-19-2025-declined-offer-neutral-2f7a16b0/",
          checkedOn: "2026-11-16",
          quote: "Word Ladder and Sudoku among other Leetcode Hards",
        },
      },
    ],
  },
  {
    key: "sudoku-solver",
    space: "code",
    title: "Sudoku Solver",
    summary:
      "Remplir les cases vides d'une grille de sudoku pour obtenir une solution valide ; signalé comme un 'Sudoku' de niveau Hard sans plus de détail.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/sudoku-solver/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Jointaro — Citadel SWE Intern Interview, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/citadel/experiences/swe-intern-united-states-november-19-2025-declined-offer-neutral-2f7a16b0/",
          checkedOn: "2026-11-16",
          quote: "Word Ladder and Sudoku among other Leetcode Hards",
        },
      },
    ],
  },
  {
    key: "frog-jump",
    space: "code",
    title: "Frog Jump",
    summary:
      "Déterminer si une grenouille peut traverser une rivière en sautant sur des pierres, avec une contrainte de variation de distance entre deux sauts.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/frog-jump/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label:
            "Jointaro — Citadel Software Engineer Intern Interview, Feb 2025",
          url: "https://www.jointaro.com/interviews/companies/citadel/experiences/software-engineer-intern-new-york-ny-february-20-2025-no-offer-positive-9bf55d32/",
          checkedOn: "2026-11-16",
          quote: "Superday: Frog Jump (DP) with a twist, kinda",
        },
      },
    ],
  },
  {
    key: "trapping-rain-water",
    space: "code",
    title: "Trapping Rain Water",
    summary:
      "Calculer la quantité d'eau de pluie retenue par un relief représenté par un tableau de hauteurs, posé comme une variante du problème classique.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/trapping-rain-water/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Millennium",
        aliases: ["Millennium Management"],
        source: {
          label: "Glassdoor — Millennium Quantitative Developer, Apr 2025",
          url: "https://www.glassdoor.ie/Interview/Millennium-Quantitative-Developer-Interview-Questions-EI_IE850344.0,10_KO11,33.htm",
          checkedOn: "2026-11-16",
          quote:
            "The question was basically a variation of the trapping rain water leetcode problem.",
        },
      },
    ],
  },
  {
    key: "merge-intervals",
    space: "code",
    title: "Merge Intervals",
    summary:
      "Fusionner les intervalles qui se chevauchent dans un tableau, posé comme une question proche de ce problème classique à l'OA.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/merge-intervals/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Millennium",
        aliases: ["Millennium Management"],
        source: {
          label:
            "LinkedIn — Kanak Agrawal, Millennium Management Bangalore interview",
          url: "https://www.linkedin.com/posts/kanak-agrawal-_01-matrix-leetcode-activity-7407468874180235264-1lEF",
          checkedOn: "2026-11-16",
          quote: "One array problem (similar to Merge Intervals)",
        },
      },
    ],
  },
  {
    key: "smallest-rectangle-enclosing-black-pixels",
    space: "code",
    title: "Smallest Rectangle Enclosing Black Pixels",
    summary:
      "Trouver le plus petit rectangle englobant tous les pixels noirs connectés dans une grille binaire.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/smallest-rectangle-enclosing-black-pixels/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "LeetCode Discuss — Google L3 Onsite, 2024",
          url: "https://leetcode.com/discuss/post/5272684/google-l3-onsite-by-anonymous_user-2e6x/",
          checkedOn: "2026-11-16",
          quote:
            "Onsite 2: https://leetcode.com/problems/smallest-rectangle-enclosing-black-pixels/description/",
        },
      },
    ],
  },
  {
    key: "best-time-to-buy-and-sell-stock-with-cooldown",
    space: "code",
    title: "Best Time to Buy and Sell Stock with Cooldown",
    summary:
      "Maximiser le profit sur une série de prix d'une action, avec un jour de pause obligatoire après chaque vente ; posé comme une variante.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/best-time-to-buy-and-sell-stock-with-cooldown/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "LeetCode Discuss — Google L3 Onsite, 2024",
          url: "https://leetcode.com/discuss/post/5272684/google-l3-onsite-by-anonymous_user-2e6x/",
          checkedOn: "2026-11-16",
          quote:
            "Onsite 3: Variation of https://leetcode.com/problems/best-time-to-buy-and-sell-stock-with-cooldown/description/",
        },
      },
    ],
  },
  {
    key: "time-taken-to-cross-the-door",
    space: "code",
    title: "Time Taken to Cross the Door",
    summary:
      "Simuler des personnes qui doivent entrer et sortir par une seule porte, seconde par seconde, selon un ordre de priorité.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/time-taken-to-cross-the-door/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label: "LeetCode Discuss — Google L4 Complete Experience, 2025",
          url: "https://leetcode.com/discuss/post/6686200/google-l4-complete-experience-by-anonymo-mh1a/",
          checkedOn: "2026-11-16",
          quote:
            "This question : https://leetcode.com/problems/time-taken-to-cross-the-door/description/",
        },
      },
    ],
  },
  {
    key: "lru-cache",
    space: "code",
    title: "LRU Cache",
    summary:
      "Concevoir un cache qui évince l'élément le moins récemment utilisé lorsque sa capacité est dépassée.",
    skills: ["data-structures", "algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/lru-cache/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label:
            "LeetCode Discuss — Meta Onsite, Software Engineer E4, USA (Offer)",
          url: "https://leetcode.com/discuss/post/6421121/meta-onsite-software-engineer-e4-usa-off-7omc/",
          checkedOn: "2026-11-16",
          quote: "2. 146. LRU Cache",
        },
      },
      {
        company: "Microsoft",
        source: {
          label: "LeetCode Discuss — Microsoft L64 Hyderabad (Offer)",
          url: "https://leetcode.com/discuss/post/5618345/microsoft-l64-hyderabad-offer-by-anonymo-muof/",
          checkedOn: "2026-11-16",
          quote: "Design LRU cache.",
        },
      },
    ],
  },
  {
    key: "kth-largest-element-in-an-array",
    space: "code",
    title: "Kth Largest Element in an Array",
    summary:
      "Trouver le k-ième plus grand élément d'un tableau, en discutant tas versus quickselect.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/kth-largest-element-in-an-array/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label:
            "LeetCode Discuss — Meta Onsite, Software Engineer E4, USA (Offer)",
          url: "https://leetcode.com/discuss/post/6421121/meta-onsite-software-engineer-e4-usa-off-7omc/",
          checkedOn: "2026-11-16",
          quote: "215. Kth Largest Element in an Array",
        },
      },
    ],
  },
  {
    key: "valid-palindrome-ii",
    space: "code",
    title: "Valid Palindrome II",
    summary:
      "Vérifier si une chaîne peut devenir un palindrome après la suppression d'au plus un caractère.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/valid-palindrome-ii/",
    },
    difficulty: "easy",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Menlo Park Onsite, IC5",
          url: "https://leetcode.com/discuss/post/5768173/meta-menlo-park-onsite-ic5-by-anonymous_-yj8g/",
          checkedOn: "2026-11-16",
          quote:
            "check if give string is palindrome with condition one letter can be ignored",
        },
      },
    ],
  },
  {
    key: "minimum-remove-to-make-valid-parentheses",
    space: "code",
    title: "Minimum Remove to Make Valid Parentheses",
    summary:
      "Retirer le minimum de parenthèses d'une chaîne pour qu'elle devienne valide.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/minimum-remove-to-make-valid-parentheses/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta E4 Onsite, US",
          url: "https://leetcode.com/discuss/post/5918424/meta-e4-onsite-us-by-anonymous_user-tklz/",
          checkedOn: "2026-11-16",
          quote:
            "Onsite 1st coding: https://leetcode.com/problems/minimum-remove-to-make-valid-parentheses/",
        },
      },
    ],
  },
  {
    key: "maximum-width-ramp",
    space: "code",
    title: "Maximum Width Ramp",
    summary:
      "Trouver la paire d'indices (i,j) avec i<j et nums[i] ≤ nums[j] qui maximise l'écart j-i.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/maximum-width-ramp/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label:
            "LeetCode Discuss — Amazon SDE-1 Interview Experience (Accepted)",
          url: "https://leetcode.com/discuss/post/6369243/amazon-sde-1-interview-experience-accept-kize/",
          checkedOn: "2026-11-16",
          quote: "962. Maximum Width Ramp",
        },
      },
    ],
  },
  {
    key: "course-schedule-ii",
    space: "code",
    title: "Course Schedule II",
    summary:
      "Donner un ordre valide pour suivre une liste de cours soumis à des contraintes de prérequis, via un tri topologique.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/course-schedule-ii/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label:
            "LeetCode Discuss — Amazon SDE-1 Interview Experience (Accepted)",
          url: "https://leetcode.com/discuss/post/6369243/amazon-sde-1-interview-experience-accept-kize/",
          checkedOn: "2026-11-16",
          quote: "210. Course Schedule II",
        },
      },
    ],
  },
  {
    key: "combination-sum",
    space: "code",
    title: "Combination Sum",
    summary:
      "Trouver toutes les combinaisons de nombres qui atteignent une somme cible, chaque nombre pouvant être réutilisé.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/combination-sum/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label:
            "Medium — Himanshi Khatri, Amazon SDE L5 AFTS interview, Jul 2024",
          url: "https://medium.com/@himanshik/amazon-interview-experience-7b22f5ee87c4",
          checkedOn: "2026-11-16",
          quote:
            "Leetcode-style problem on combination sum using backtracking, followed by a time complexity discussion.",
        },
      },
    ],
  },
  {
    key: "maximum-frequency-stack",
    space: "code",
    title: "Maximum Frequency Stack",
    summary:
      "Concevoir une structure qui retire l'élément le plus fréquent, en départageant par l'élément le plus récemment entré — fonctionnellement équivalente à la pile de fréquence maximale.",
    skills: ["data-structures", "algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/maximum-frequency-stack/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Microsoft",
        source: {
          label:
            "LeetCode Discuss — Microsoft SDE2 interview experience, Nov 2025",
          url: "https://leetcode.com/discuss/post/7357425/microsoft-sde2-interview-experience-by-a-9v91/",
          checkedOn: "2026-11-16",
          quote:
            "best() --> Return most frequent & removes it. If there is tie, return the last entered number",
        },
      },
    ],
  },
  {
    key: "coin-change",
    space: "code",
    title: "Coin Change",
    summary:
      "Trouver le nombre minimal de pièces nécessaires pour atteindre un montant donné.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/coin-change/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "LeetCode Discuss — Apple Junior Software Engineer (ICT-2), off-campus",
          url: "https://leetcode.com/discuss/post/7079344/",
          checkedOn: "2026-11-16",
          quote:
            "they asked Coin Change I and II, which I solved optimally with correct time complexity.",
        },
      },
    ],
  },
  {
    key: "coin-change-ii",
    space: "code",
    title: "Coin Change II",
    summary:
      "Compter le nombre de façons différentes d'atteindre un montant donné avec un jeu de pièces disponible en quantité illimitée.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/coin-change-ii/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "LeetCode Discuss — Apple Junior Software Engineer (ICT-2), off-campus",
          url: "https://leetcode.com/discuss/post/7079344/",
          checkedOn: "2026-11-16",
          quote:
            "they asked Coin Change I and II, which I solved optimally with correct time complexity.",
        },
      },
    ],
  },
  {
    key: "merge-sorted-array",
    space: "code",
    title: "Merge Sorted Array",
    summary: "Fusionner deux tableaux triés en un seul tableau trié, en place.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/merge-sorted-array/",
    },
    difficulty: "easy",
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "LeetCode Discuss — Apple Interview Experience, L4 SDE2, Hyderabad",
          url: "https://leetcode.com/discuss/post/6461783/apple-interview-experience-l4-sde-2-hyde-o46k/",
          checkedOn: "2026-11-16",
          quote: "Merge two sorted arrays",
        },
      },
    ],
  },
  {
    key: "top-k-frequent-elements",
    space: "code",
    title: "Top K Frequent Elements",
    summary: "Retourner les k éléments les plus fréquents d'un tableau.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/top-k-frequent-elements/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "LeetCode Discuss — Apple Interview Experience, L4 SDE2, Hyderabad",
          url: "https://leetcode.com/discuss/post/6461783/apple-interview-experience-l4-sde-2-hyde-o46k/",
          checkedOn: "2026-11-16",
          quote: "Find the Top K frequent elements",
        },
      },
    ],
  },
  {
    key: "jump-game",
    space: "code",
    title: "Jump Game",
    summary:
      "Déterminer si l'on peut atteindre la dernière case d'un tableau en sautant selon la valeur de chaque case, habillé ici en traversée de pierres.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/jump-game/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "GeeksforGeeks — Apple Interview Experience, SDE (On Campus), 2024",
          url: "https://www.geeksforgeeks.org/interview-experiences/apple-interview-experience-sde-on-campus-2024/",
          checkedOn: "2026-11-16",
          quote:
            "Imagine you're playing a game where you need to cross a sequence of stones to reach the final stone.",
        },
      },
    ],
  },
  {
    key: "n-queens",
    space: "code",
    title: "N-Queens",
    summary:
      "Placer n reines sur un échiquier n×n sans qu'aucune ne puisse en attaquer une autre ; l'énoncé ne nommait pas le problème.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/n-queens/",
    },
    difficulty: "hard",
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "GeeksforGeeks — Apple Interview Experience, SDE (On Campus), 2024",
          url: "https://www.geeksforgeeks.org/interview-experiences/apple-interview-experience-sde-on-campus-2024/",
          checkedOn: "2026-11-16",
          quote:
            "I recognized it as the N-Queens problem and was able to write a working solution in 25 minutes.",
        },
      },
    ],
  },
  {
    key: "house-robber",
    space: "code",
    title: "House Robber",
    summary:
      "Maximiser le butin récupérable le long d'une rue de maisons sans jamais en voler deux adjacentes la même nuit.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/house-robber/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Goldman Sachs",
        source: {
          label: "LeetCode Discuss — Goldman Sachs Interview, Associate",
          url: "https://leetcode.com/discuss/post/6213823/goldman-sachs-interview-associate-by-ano-dvcy/",
          checkedOn: "2026-11-16",
          quote: "Dynamic programming leetcode medium(house robber)",
        },
      },
    ],
  },
  {
    key: "subtree-of-another-tree",
    space: "code",
    title: "Subtree of Another Tree",
    summary:
      "Vérifier si un arbre binaire donné est exactement le sous-arbre d'un autre arbre binaire.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/subtree-of-another-tree/",
    },
    difficulty: "easy",
    seenAt: [
      {
        company: "Goldman Sachs",
        source: {
          label: "LeetCode Discuss — Goldman Sachs Interview, Associate",
          url: "https://leetcode.com/discuss/post/6213823/goldman-sachs-interview-associate-by-ano-dvcy/",
          checkedOn: "2026-11-16",
          quote: "check if given tree is subtree or not",
        },
      },
    ],
  },
  {
    key: "container-with-most-water",
    space: "code",
    title: "Container With Most Water",
    summary:
      "Trouver les deux lignes verticales qui, avec l'axe des abscisses, forment le conteneur retenant le plus d'eau.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/container-with-most-water/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "Goldman Sachs",
        source: {
          label: "OAHelper — Goldman Sachs Interview Experience, Associate",
          url: "https://www.oahelper.in/interview-experience/ODUy",
          checkedOn: "2026-11-16",
          quote:
            'Questions were "Container With Most Water" and a "Take, No Take DP variation."',
        },
      },
    ],
  },
  {
    key: "combination-sum-ii",
    space: "code",
    title: "Combination Sum II",
    summary:
      "Trouver toutes les combinaisons uniques parmi des candidats (chacun utilisable une seule fois) qui atteignent une somme cible.",
    skills: ["algorithms"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/combination-sum-ii/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label:
            "Medium — khaniqbal, JP Morgan AVP/SDE3 interview experience (Selected)",
          url: "https://khaniqbal.medium.com/jp-morgan-avp-sde3-interview-experience-selected-df2d199dfd20",
          checkedOn: "2026-11-16",
          quote:
            "First question was a recursion question : https://leetcode.com/problems/combination-sum-ii/description/",
        },
      },
    ],
  },
  {
    key: "minimum-string-length-after-removing-substrings",
    space: "code",
    title: "Minimum String Length After Removing Substrings",
    summary:
      "Retirer de façon répétée les sous-chaînes 'AB' ou 'CD' d'une chaîne pour en minimiser la longueur finale.",
    skills: ["algorithms", "data-structures"],
    platform: {
      label: "LeetCode",
      url: "https://leetcode.com/problems/minimum-string-length-after-removing-substrings/",
    },
    difficulty: "medium",
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label:
            "interviewexperiences.in — JP Morgan | SE3 | Bangalore | Offer",
          url: "https://interviewexperiences.in/experience/jp-morgan-chase/jp-morganse3bangaloreoffer",
          checkedOn: "2026-11-16",
          quote:
            "One question was Minimum String Length After Removing Substrings.",
        },
      },
    ],
  },
  {
    key: "how-many-digits-are-there-in-2-50",
    space: "technique",
    title: "Combien de chiffres a 2^50 ?",
    summary:
      "Estimer rapidement, de tête, le nombre de chiffres de 2 puissance 50 — question classique de mental math chez les market makers.",
    skills: ["probability", "mental-math"],
    platform: null,
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label:
            "Glassdoor — Jane Street Assistant Trader Summer Internship, Feb 2010",
          url: "https://www.glassdoor.com/Interview/Jane-Street-Assistant-Trader-Summer-Internship-Interview-Questions-EI_IE255549.0,11_KO12,46.htm",
          checkedOn: "2026-11-16",
          quote: "How many digits are there in 2^50?",
        },
      },
    ],
  },
  {
    key: "three-mislabeled-bags-of-fruit",
    space: "technique",
    title: "Trois sacs de fruits mal étiquetés",
    summary:
      "Déduire avec le minimum de tirages le vrai contenu de trois sacs de fruits dont les étiquettes sont toutes fausses.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label:
            "Wall Street Oasis — Detailed In-Person Jane Street Interview (Software Engineer)",
          url: "https://www.wallstreetoasis.com/forum/off-topic/detailed-in-person-jane-street-interview-software-engineer",
          checkedOn: "2026-11-16",
          quote: "Three bags: Oranges, Apples, Mixed. All mislabeled.",
        },
      },
    ],
  },
  {
    key: "tennis-score-30-30-probability-of-winning-the-game",
    space: "technique",
    title: "Tennis à 30-30 : probabilité de gagner le jeu",
    summary:
      "Calculer la probabilité de remporter un jeu de tennis à 30-30 en connaissant la probabilité de gagner un point.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "Optiver",
        source: {
          label: "Glassdoor — Optiver Derivatives Trader, Jan 2016",
          url: "https://www.glassdoor.co.uk/Interview/Optiver-Derivatives-Trader-Interview-Questions-EI_IE243355.0,7_KO8,26.htm",
          checkedOn: "2026-11-16",
          quote:
            "If A and B are playing tennis and the score is 30-30, what is the chance that A wins the game?",
        },
      },
    ],
  },
  {
    key: "which-of-two-uniform-random-variables-is-larger",
    space: "technique",
    title: "Laquelle de deux uniformes est la plus grande ?",
    summary:
      "Calculer la probabilité que la première de deux variables uniformes sur [0,1] soit plus grande que la seconde.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading Internship, Amsterdam, Nov 2025",
          url: "https://www.glassdoor.com.au/Interview/IMC-Trading-Internship-Interview-Questions-EI_IE278100.0,11_KO12,22.htm",
          checkedOn: "2026-11-16",
          quote:
            "given two random variables uniformly selected on 0,1 what is probability first one scared is bigger than second one.",
        },
      },
    ],
  },
  {
    key: "breaking-a-stick-in-a-line-of-n-people",
    space: "technique",
    title: "Un bâton cassé dans une file de n personnes",
    summary:
      "Calculer la probabilité qu'une personne dans une file reçoive un morceau de bâton plus long que celle juste derrière elle, le bâton étant cassé en deux uniformément à chaque étape.",
    skills: ["probability"],
    platform: null,
    seenAt: [
      {
        company: "IMC Trading",
        source: {
          label: "Glassdoor — IMC Trading Graduate Trader, Amsterdam",
          url: "https://www.glassdoor.ie/Interview/IMC-Trading-Graduate-Trader-Interview-Questions-EI_IE278100.0,11_KO12,27.htm",
          checkedOn: "2026-11-16",
          quote:
            "Line with n people. You have a stick, which you break in 2 pieces uniformly.",
        },
      },
    ],
  },
  {
    key: "pricing-a-coin-flip-game-with-asymmetric-payouts",
    space: "technique",
    title: "Prix d'un pile ou face à gains asymétriques",
    summary:
      "Évaluer le prix équitable d'un jeu de pile ou face à gains asymétriques en discutant espérance et variance.",
    skills: ["probability", "finance"],
    platform: null,
    seenAt: [
      {
        company: "Citadel",
        aliases: ["Citadel Securities"],
        source: {
          label: "Glassdoor — Citadel interview question, Dec 2025",
          url: "https://www.glassdoor.com/Interview/They-asked-me-to-explain-how-I-would-price-a-coin-flip-game-with-asymmetric-payouts-and-to-discuss-the-expected-value-and-v-QTN_8717460.htm",
          checkedOn: "2026-11-16",
          quote:
            "They asked me to explain how I would price a coin flip game with asymmetric payouts and to discuss the expected value and variance.",
        },
      },
    ],
  },
  {
    key: "design-a-distributed-logging-system",
    space: "technique",
    title: "Concevoir un système de journalisation distribué",
    summary:
      "Concevoir à l'oral un système de journalisation distribué en traitant la forte concurrence, l'équilibrage de charge et la tolérance aux pannes.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label:
            "Jointaro — Google Senior Engineer Interview, New York, Dec 2024",
          url: "https://www.jointaro.com/interviews/companies/google/experiences/senior-engineer-new-york-ny-december-13-2024-accepted-offer-positive-14411f42/",
          checkedOn: "2026-11-16",
          quote:
            "The interviewer asked me to design a distributed logging system.",
        },
      },
    ],
  },
  {
    key: "design-instagram",
    space: "technique",
    title: "Concevoir Instagram",
    summary:
      "Concevoir à l'oral les grandes lignes d'Instagram, en se limitant à la publication et au suivi d'autres comptes.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label:
            "LeetCode Discuss — Meta Onsite, Software Engineer E4, USA (Offer)",
          url: "https://leetcode.com/discuss/post/6421121/meta-onsite-software-engineer-e4-usa-off-7omc/",
          checkedOn: "2026-11-16",
          quote:
            "When identifying the requirements the interviewer simplified the problem to only posting and following.",
        },
      },
    ],
  },
  {
    key: "design-ticketmaster",
    space: "technique",
    title: "Concevoir Ticketmaster",
    summary:
      "Concevoir à l'oral un système de vente de billets en ligne capable de gérer de forts pics de demande.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta E4 Onsite, US",
          url: "https://leetcode.com/discuss/post/5918424/meta-e4-onsite-us-by-anonymous_user-tklz/",
          checkedOn: "2026-11-16",
          quote: "I was asked to design ticket master.",
        },
      },
    ],
  },
  {
    key: "design-an-api-rate-limiter",
    space: "technique",
    title: "Concevoir un limiteur de débit d'API",
    summary:
      "Concevoir l'architecture d'un limiteur de débit d'API en discutant les choix de conception, les compromis et la gestion des pannes à grande échelle.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label:
            "LeetCode Discuss — JPMC SDE 2 Interview Experience, Offered SDE 3, India, 2025",
          url: "https://leetcode.com/discuss/post/7421234/jpmc-sde-2-interview-experience-offered-rkt60/",
          checkedOn: "2026-11-16",
          quote: "Task: Design a High-Level Design for an API Rate Limiter.",
        },
      },
    ],
  },
  {
    key: "design-a-residential-elevator-control-system",
    space: "technique",
    title: "Concevoir le contrôle d'un ascenseur",
    summary:
      "Concevoir le logiciel de contrôle d'un ascenseur résidentiel : prise en charge des requêtes, règles de mouvement, sécurité et fiabilité.",
    skills: ["system-design"],
    platform: null,
    seenAt: [
      {
        company: "Microsoft",
        source: {
          label:
            "LeetCode Discuss — Microsoft SDE2 interview experience, Nov 2025",
          url: "https://leetcode.com/discuss/post/7357425/microsoft-sde2-interview-experience-by-a-9v91/",
          checkedOn: "2026-11-16",
          quote: "Design a Residential Elevator Control System",
        },
      },
    ],
  },
  {
    key: "amazon-leadership-principle-ownership",
    space: "fit",
    title: "Principe Amazon : Ownership",
    summary:
      "Les entretiens Amazon évaluent explicitement ce principe officiel : agir comme un propriétaire, penser long terme, ne jamais dire que ce n'est pas son travail.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label: "amazon.jobs — Leadership Principles (page officielle)",
          url: "https://www.amazon.jobs/content/en/our-workplace/leadership-principles",
          checkedOn: "2026-11-16",
          quote:
            "Leaders are owners. They think long term and don't sacrifice long-term value for short-term results.",
        },
      },
    ],
  },
  {
    key: "describe-going-beyond-your-assigned-work",
    space: "fit",
    title: "Quand as-tu fait plus que ce qu'on te demandait ?",
    summary:
      "Raconter une situation où l'on a fait plus que ce qui était demandé et obtenu un résultat concret, au titre d'une question Leadership Principles.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Amazon",
        aliases: ["Amazon Web Services", "AWS"],
        source: {
          label:
            "LeetCode Discuss — Amazon SDE-1 Interview Experience (Accepted)",
          url: "https://leetcode.com/discuss/post/6369243/amazon-sde-1-interview-experience-accept-kize/",
          checkedOn: "2026-11-16",
          quote:
            "Describe a situation where you put in extra effort beyond your assigned work and achieved success.",
        },
      },
    ],
  },
  {
    key: "tell-me-about-a-time-a-colleague-disagreed-with-you",
    space: "fit",
    title: "Un désaccord avec un collègue",
    summary:
      "Raconter un désaccord avec un collègue et la façon dont il a été géré, question comportementale classique du dernier tour.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Meta",
        aliases: ["Meta Platforms", "Facebook"],
        source: {
          label: "LeetCode Discuss — Meta Menlo Park Onsite, IC5",
          url: "https://leetcode.com/discuss/post/5768173/meta-menlo-park-onsite-ic5-by-anonymous_-yj8g/",
          checkedOn: "2026-11-16",
          quote: "Tell me about time when your colleague disagreed with you",
        },
      },
    ],
  },
  {
    key: "why-do-you-want-to-join-microsoft",
    space: "fit",
    title: "Pourquoi Microsoft ?",
    summary:
      "Question de motivation posée en intercalant quelques tours comportementaux entre deux exercices LeetCode easy/medium.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Microsoft",
        source: {
          label:
            "Jointaro — Microsoft Software Engineer Intern Interview, Redmond, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/microsoft/experiences/software-engineer-intern-redmond-washington-november-21-2025-accepted-offer-positive-f8c14f3c/",
          checkedOn: "2026-11-16",
          quote: "Why do you want to join Microsoft?",
        },
      },
    ],
  },
  {
    key: "why-apple",
    space: "fit",
    title: "Pourquoi Apple ?",
    summary:
      "Question de motivation posée en fin d'entretien téléphonique, après un exercice LeetCode medium-hard.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Apple",
        source: {
          label:
            "Jointaro — Apple SWE Intern Interview, Washington DC, May 2025",
          url: "https://www.jointaro.com/interviews/companies/apple/experiences/swe-intern-washington-dc-may-14-2025-declined-offer-positive-0136b6dc/",
          checkedOn: "2026-11-16",
          quote: "Why Apple?",
        },
      },
    ],
  },
  {
    key: "why-do-you-want-to-join-jane-street",
    space: "fit",
    title: "Pourquoi Jane Street ?",
    summary:
      "Question de motivation posée après un exercice d'algorithmique, avant que l'entretien ne bascule vers la voie trader.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Jane Street",
        source: {
          label:
            "Jointaro — Jane Street Software Engineer Interview, Hong Kong, Nov 2025",
          url: "https://www.jointaro.com/interviews/companies/jane-street/experiences/software-engineer-hong-kong-china-november-25-2025-no-offer-positive-f2984df1/",
          checkedOn: "2026-11-16",
          quote: "Why do you want to join Jane Street?",
        },
      },
    ],
  },
  {
    key: "describe-a-real-learning-experience",
    space: "fit",
    title: "Une vraie expérience d'apprentissage",
    summary:
      "Décrire une expérience récente vécue comme un véritable apprentissage, situation et résultat à l'appui — question posée en entretien vidéo HireVue.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "JPMorgan",
        aliases: ["J.P. Morgan", "JPMorgan Chase"],
        source: {
          label:
            "Medium — Saujanya Raj, JP Morgan Chase & Co. On-Campus Internship Interview Experience",
          url: "https://medium.com/@saujanyaraj.07/jp-morgan-chase-co-on-campus-internship-experience-selected-d74db6a43be4",
          checkedOn: "2026-11-16",
          quote:
            "Provide an example of a recent experience that you would describe as a real learning experience.",
        },
      },
    ],
  },
  {
    key: "how-do-you-handle-team-conflicts-and-google-s-culture",
    space: "fit",
    title: "Conflits d'équipe et culture de Google",
    summary:
      "Évaluer la gestion des conflits d'équipe, la pression des échéances et l'adhésion à la culture d'entreprise lors du tour comportemental.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Google",
        aliases: ["Alphabet"],
        source: {
          label:
            "Jointaro — Google Senior Engineer Interview, New York, Dec 2024",
          url: "https://www.jointaro.com/interviews/companies/google/experiences/senior-engineer-new-york-ny-december-13-2024-accepted-offer-positive-14411f42/",
          checkedOn: "2026-11-16",
          quote:
            "The interviewer asked how I handle team conflicts, complete urgent tasks under pressure, and my thoughts on Google's corporate culture.",
        },
      },
    ],
  },
  {
    key: "why-trading-why-flow-traders",
    space: "fit",
    title: "Pourquoi le trading, pourquoi Flow Traders ?",
    summary:
      "Question de motivation sur le choix du trading et de Flow Traders en particulier, posée au premier tour HR.",
    skills: ["behavioral"],
    platform: null,
    seenAt: [
      {
        company: "Flow Traders",
        source: {
          label:
            "Glassdoor — Flow Traders Business Course Interview, Amsterdam, Oct 2023",
          url: "https://www.glassdoor.com/Interview/Flow-Traders-Business-Course-Interview-Questions-EI_IE258344.0,12_KO13,28.htm",
          checkedOn: "2026-11-16",
          quote:
            "Why Trading? Why FlowTraders? What is hedging? How to arbitrage from the market?",
        },
      },
    ],
  },
];
