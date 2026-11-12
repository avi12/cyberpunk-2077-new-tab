import { everyFileRules, syntaxRules, typeAwareRules } from "./eslint-config/google-style.js";
import expandNestedObjectExpression from "./eslint-rules/expand-nested-object-expression.js";
import expandNestedTypeLiteral from "./eslint-rules/expand-nested-type-literal.js";
import expandSvelteBlock from "./eslint-rules/expand-svelte-block.js";
import multilineArgumentParenthesisNewline from "./eslint-rules/multiline-arg-paren-newline.js";
import noEmDash from "./eslint-rules/no-em-dash.js";
import noPaddedTag from "./eslint-rules/no-padded-tag.js";
import stylistic from "@stylistic/eslint-plugin";
import importNewlines from "eslint-plugin-import-newlines";
import perfectionist from "eslint-plugin-perfectionist";
import svelteEslint from "eslint-plugin-svelte";
import unusedImports from "eslint-plugin-unused-imports";
import { globalIgnores } from "eslint/config";
import globals from "globals";
import svelteParser from "svelte-eslint-parser";
import typescriptEslint from "typescript-eslint";

const projectSyntax = [
  {
    selector: "MemberExpression[object.name='Reflect']",
    message: "Do not use Reflect. Use direct property access instead."
  },
  {
    selector: "VariableDeclarator[init.type='ConditionalExpression'][init.consequent.type='ArrowFunctionExpression']",
    message: "Declare a named function instead of assigning an arrow function to a variable - fold the condition inside the function body."
  },
  {
    selector: "VariableDeclarator[init.type='ConditionalExpression'][init.alternate.type='ArrowFunctionExpression']",
    message: "Declare a named function instead of assigning an arrow function to a variable - fold the condition inside the function body."
  },
  {
    // Svelte content tags only: a `{cond ? a : b}` that outputs text reads as
    // markup in an {#if}/{:else} block. Attribute values may keep a ternary.
    selector: "SvelteMustacheTag:not([parent.type='SvelteAttribute']):not([parent.type='SvelteStyleDirective']) > ConditionalExpression",
    message: "Do not use a ternary in a template tag - use an {#if}/{:else} block instead."
  }
];

const restrictedSyntax = [...projectSyntax, ...syntaxRules];
// Adapted from avi/pade. Logic and correctness rules live in oxlint
// (.oxlintrc.json) - ESLint only carries what oxlint cannot: formatting,
// selector bans and the local custom rules
const tsStyleRules = {
  // Only the auto-removal of dead imports lives here: oxlint reports unused
  // variables, but its plain --fix does not remove an import.
  "unused-imports/no-unused-imports": "error",
  // oxlint bans it in .ts; this carries the ban into .svelte, which oxlint
  // does not read.
  "@typescript-eslint/no-explicit-any": "error",
  "perfectionist/sort-imports": [
    "error",
    {
      type: "alphabetical",
      order: "asc",
      newlinesBetween: "ignore",
      sortSideEffects: true,
      groups: [["side-effect", "builtin", "external", "internal", "parent", "sibling", "index", "unknown"]]
    }
  ],
  "perfectionist/sort-named-imports": ["error", {
    type: "alphabetical",
    order: "asc",
    ignoreCase: true
  }],
  "perfectionist/sort-named-exports": ["error", {
    type: "alphabetical",
    order: "asc",
    ignoreCase: true
  }],
  "@stylistic/quotes": ["error", "double", { allowTemplateLiterals: "always" }],
  "@stylistic/quote-props": ["error", "as-needed"],
  "@stylistic/semi": ["error"],
  "@stylistic/indent": ["error", 2],
  "@stylistic/arrow-parens": ["error", "as-needed"],
  "@stylistic/object-curly-spacing": ["error", "always"],
  "@stylistic/brace-style": "error",
  "@stylistic/comma-dangle": ["error", "never"],
  "@stylistic/no-trailing-spaces": "error",
  "@stylistic/eol-last": ["error", "always"],
  "@stylistic/no-multiple-empty-lines": [
    "error",
    {
      max: 1,
      maxEOF: 0,
      maxBOF: 0
    }
  ],
  "@stylistic/comma-spacing": ["error", {
    before: false,
    after: true
  }],
  "@stylistic/key-spacing": ["error", {
    beforeColon: false,
    afterColon: true
  }],
  "@stylistic/keyword-spacing": ["error", {
    before: true,
    after: true
  }],
  "@stylistic/space-before-blocks": "error",
  "@stylistic/space-before-function-paren": [
    "error",
    {
      named: "never",
      asyncArrow: "always",
      catch: "always"
    }
  ],
  "@stylistic/space-infix-ops": "error",
  "@stylistic/space-in-parens": ["error", "never"],
  "@stylistic/array-bracket-spacing": ["error", "never"],
  "@stylistic/computed-property-spacing": ["error", "never"],
  "@stylistic/template-curly-spacing": ["error", "never"],
  "@stylistic/block-spacing": ["error", "always"],
  "@stylistic/semi-spacing": ["error", {
    before: false,
    after: true
  }],
  "@stylistic/no-extra-semi": "error",
  "@stylistic/type-annotation-spacing": "error",
  "@stylistic/member-delimiter-style": [
    "error",
    {
      multiline: {
        delimiter: "semi",
        requireLast: true
      },
      singleline: {
        delimiter: "semi",
        requireLast: false
      }
    }
  ],
  "@stylistic/no-mixed-spaces-and-tabs": "error",
  "@stylistic/no-tabs": "error",
  "@stylistic/max-len": [
    "error",
    {
      code: 120,
      ignoreUrls: true,
      ignoreStrings: true,
      ignoreTemplateLiterals: true,
      ignoreRegExpLiterals: true,
      // An SVG path, and the window's prose: a sentence in a markup attribute
      // is a string like any other, and a line break in it would be shown.
      ignorePattern: "d=\"[^\"]*\"|[\\w-]+=\"[^\"{}]{40,}\""
    }
  ],
  "@stylistic/padded-blocks": ["error", "never"],
  "@stylistic/rest-spread-spacing": ["error", "never"],
  "@stylistic/spaced-comment": ["error", "always"],
  "import-newlines/enforce": [
    "error",
    {
      items: 4,
      "max-len": 120,
      forceSingleLine: true
    }
  ],
  "@stylistic/object-curly-newline": [
    "error",
    {
      ObjectExpression: {
        consistent: true,
        multiline: true
      },
      ObjectPattern: {
        consistent: true,
        multiline: true
      },
      ExportDeclaration: {
        consistent: true,
        multiline: true
      }
    }
  ],
  "@stylistic/object-property-newline": ["error", { allowAllPropertiesOnSameLine: false }],
  "@stylistic/padding-line-between-statements": [
    "error",
    {
      blankLine: "always",
      prev: "import",
      next: ["const", "let", "function", "export", "type"]
    },
    {
      blankLine: "any",
      prev: "import",
      next: "import"
    },
    {
      blankLine: "always",
      prev: "*",
      next: "if"
    },
    {
      blankLine: "never",
      prev: ["const", "let"],
      next: "if"
    },
    {
      blankLine: "always",
      prev: "if",
      next: "*"
    }
  ],
  "perfectionist/sort-objects": [
    "error",
    {
      type: "unsorted",
      newlinesBetween: 0
    }
  ],
  "@stylistic/function-call-argument-newline": ["error", "consistent"],
  "@stylistic/function-paren-newline": ["error", "consistent"],
  "local/expand-nested-object-expression": "error",
  "local/expand-nested-type-literal": "error",
  "local/multiline-arg-paren-newline": "error",
  "local/no-padded-tag": "error",
  // Flat Win32 calls are bound in the native.ts files only (src/window/native.ts,
  // src/tray/native.ts and src/devices/native.ts, and the shared src/win32-calls.ts,
  // exempt below), as a WinUI app keeps every
  // [DllImport] in its Native folder.
  // Arrow-function-to-variable is enforced by oxlint's func-style (allowArrowFunctions:
  // false), but that only catches a direct `const x = () => ...` - a ternary that
  // picks between two arrows evades it, so the selectors below close that gap.
  "no-restricted-syntax": ["error", ...restrictedSyntax],
  ...everyFileRules
};

const sharedPlugins = {
  "@stylistic": stylistic,
  "@typescript-eslint": typescriptEslint.plugin,
  "import-newlines": importNewlines,
  "unused-imports": unusedImports,
  perfectionist,
  local: {
    rules: {
      "expand-nested-object-expression": expandNestedObjectExpression,
      "expand-nested-type-literal": expandNestedTypeLiteral,
      "expand-svelte-block": expandSvelteBlock,
      "multiline-arg-paren-newline": multilineArgumentParenthesisNewline,
      "no-em-dash": noEmDash,
      "no-padded-tag": noPaddedTag
    }
  }
};

// Type-aware rules read the same tsconfig tsc does; a file it does not list
// (the config files) is linted by the default project.
const typeAwareParserOptions = {
  projectService: {
    allowDefaultProject: ["*.config.js"]
  },
  tsconfigRootDir: import.meta.dirname
};

const testFiles = ["test/**"];
// What runs on import by design: the sidecar and the dev host are programs.
const entryFiles = ["src/window/main.ts", "src/window/window.ts", "src/host/main.ts", "scripts/*.ts"];

// The window runs under Node, not in a webview.
export default [
  ...svelteEslint.configs["flat/recommended"],
  globalIgnores(["src/protocol/*.g.ts", "dist/", "dist-app/", "node_modules/", ".verify/", "eslint-rules/", "eslint-config/", "src-tauri/", "scripts/uia.ps1"]),
  {
    files: ["**/*.{ts,js,mjs}"],
    languageOptions: {
      parser: typescriptEslint.parser,
      parserOptions: typeAwareParserOptions,
      globals: globals.node
    },
    plugins: sharedPlugins,
    rules: {
      ...tsStyleRules,
      ...typeAwareRules
    }
  },
  {
    files: ["**/*.svelte"],
    languageOptions: {
      parser: svelteParser,
      parserOptions: {
        parser: typescriptEslint.parser,
        extraFileExtensions: [".svelte"],
        ...typeAwareParserOptions
      },
      globals: globals.node
    },
    plugins: sharedPlugins,
    rules: {
      ...tsStyleRules,
      ...typeAwareRules,
      "svelte/no-at-html-tags": "off",
      "svelte/indent": ["error", { indent: 2 }],
      "svelte/sort-attributes": "error",
      "svelte/shorthand-directive": "error",
      "svelte/first-attribute-linebreak": ["error"],
      "svelte/shorthand-attribute": ["error", { prefer: "always" }],
      "local/expand-svelte-block": "error"
    }
  },
  {
    files: testFiles,
    rules: {
      "@typescript-eslint/no-magic-numbers": "off",
      "max-nested-callbacks": "off"
    }
  },
  {
    files: entryFiles,
    rules: {
      "no-restricted-syntax": ["error", ...restrictedSyntax]
    }
  },
  {
    files: ["*.config.{js,ts}"],
    rules: {
      "no-restricted-exports": "off",
      "@typescript-eslint/naming-convention": "off"
    }
  }
];
