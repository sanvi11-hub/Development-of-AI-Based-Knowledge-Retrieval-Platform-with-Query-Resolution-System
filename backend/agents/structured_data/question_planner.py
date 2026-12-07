
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
import json
import re


@dataclass
class AnalysisPlan:
    operation: str
    columns: list[str] = field(default_factory=list)
    group_by: list[str] = field(default_factory=list)
    filters: list[dict[str, Any]] = field(default_factory=list)
    parameters: dict[str, Any] = field(default_factory=dict)
    clarification: str | None = None
    confidence: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "operation": self.operation,
            "columns": self.columns,
            "group_by": self.group_by,
            "filters": self.filters,
            "parameters": self.parameters,
            "clarification": self.clarification,
            "confidence": self.confidence,
        }


class QuestionPlanner:
    """Convert natural-language CSV questions into structured plans."""

    def __init__(self):
        self.response_agent = None

    def set_response_agent(self, response_agent):
        """Inject the shared Gemini/Groq response provider."""
        self.response_agent = response_agent

    OPERATION_PATTERNS = {
        "overview": (
            r"\b(overview|summari[sz]e|describe|"
            r"analy[sz]e|insights|profile)\b"
        ),
        "missing_values": (
            r"\b(missing values?|null values?|empty values?|"
            r"blank values?|na values?)\b"
        ),
        "duplicates": (
            r"\b(duplicate|duplicated|repeated rows?)\b"
        ),
        "correlation": (
            r"\b(correlation|correlate|relationship between|"
            r"associated with)\b"
        ),
        "distribution": (
            r"\b(distribution|frequency|spread of)\b"
        ),
        "group_analysis": (
            r"\b(break\s+down|breakdown|group(?:ed)?|compare\s+across)\b"
        ),
        "percentage": (
            r"\b(percentage|percent|proportion|share of|"
            r"what fraction)\b"
        ),
        "top_n": (
            r"\b(top|highest|largest|most|best)\b"
        ),
        "bottom_n": (
            r"\b(bottom|lowest|smallest|least|worst)\b"
        ),
        "percentile": r"\b(percentile|quantile)\b",
        "median": r"\b(median)\b",
        "standard_deviation": (
            r"\b(standard deviation|std dev|std\. dev|stdev)\b"
        ),
        "variance": r"\bvariance\b",
        "mean": r"\b(mean|average|avg)\b",
        "sum": r"\b(sum|total amount|total value)\b",
        "minimum": r"\b(minimum|min)\b",
        "maximum": r"\b(maximum|max)\b",
        "unique": (
            r"\b(unique|distinct|different values|"
            r"how many different)\b"
        ),
        
        "count": (
            r"\b(how many|count|number of|total number)\b"
        ),
        "column_list": (
            r"\b(columns|column names|fields|features)\b"
        ),
        "row_count": (
            r"\b(rows|records|observations)\b"
        ),
    }

    COMPARISON_OPERATORS = [
        (
            r"\b(greater than or equal to|at least)\b",
            ">=",
        ),
        (
            r"\b(less than or equal to|at most)\b",
            "<=",
        ),
        (
            r"\b(greater than|more than|above|over|exceeding)\b",
            ">",
        ),
        (
            r"\b(less than|below|under|fewer than)\b",
            "<",
        ),
        (
            r"\b(equal to|equals|is|are)\b",
            "==",
        ),
    ]

    AGGREGATIONS = {
        "mean": "mean",
        "average": "mean",
        "avg": "mean",
        "median": "median",
        "sum": "sum",
        "total": "sum",
        "minimum": "min",
        "min": "min",
        "maximum": "max",
        "max": "max",
        "count": "count",
        "standard deviation": "std",
        "variance": "var",
    }

    # ======================================================
    # PUBLIC PLANNING INTERFACE
    # ======================================================

    def plan(
        self,
        question: str,
        profile: dict[str, Any],
    ) -> AnalysisPlan:
        """Plan locally first, then use the LLM when necessary."""

        local_plan = self._plan_locally(question, profile)

        needs_llm = (
            local_plan.operation in {"unknown", "clarification"}
            or local_plan.clarification is not None
            or local_plan.confidence < 0.65
        )

        if not needs_llm or self.response_agent is None:
            return local_plan

        return self._plan_with_llm(
            question,
            profile,
            local_plan,
        )

    # ======================================================
    # LOCAL PLANNING
    # ======================================================

    def _plan_locally(
        self,
        question: str,
        profile: dict[str, Any],
    ) -> AnalysisPlan:

        if not isinstance(question, str) or not question.strip():
            return self._clarify(
                "Please enter a question about the dataset."
            )

        normalized = self._normalize(question)
        columns = profile.get("columns", [])

        if not isinstance(columns, list):
            return self._clarify(
                "The dataset schema could not be interpreted."
            )

        mentioned_columns = self._find_mentioned_columns(
            normalized,
            columns,
        )

        operation, confidence = self._detect_operation(normalized)
        parameters = {}
        group_by = self._find_group_columns(
            normalized,
            columns,
        )

        # Detect numeric ranges such as "age groups".
        if group_by:
            for group_column in group_by:
                column_profile = next(
                    (
                        item for item in columns
                        if item.get("name") == group_column
                    ),
                    {},
                )

                is_numeric = column_profile.get("data_type") == "numeric"

                group_pattern = (
                    r"(?<![a-z0-9])"
                    + re.escape(self._normalize(group_column))
                    + r"(?![a-z0-9])\s+groups?\b"
                )

                if is_numeric and re.search(group_pattern, normalized):
                    parameters["numeric_grouping"] = True
                    parameters["bins"] = 5

        # Aggregation intent
        aggregation = self._detect_aggregation(normalized)

        if aggregation:
            parameters["aggregation"] = aggregation

        # Ranking parameters
        top_match = re.search(
            r"\b(top|bottom)\s+(\d+)\b",
            normalized,
        )

        if top_match:
            parameters["limit"] = max(
                1,
                min(int(top_match.group(2)), 100),
            )
            parameters["direction"] = (
                "desc"
                if top_match.group(1) == "top"
                else "asc"
            )

        # Rank groups for explicit top/bottom limits or aggregate comparisons.
        if group_by and operation in {"top_n", "bottom_n"}:
            if top_match is not None or aggregation not in {"max", "min"}:
                parameters["rank_groups"] = True
                parameters["direction"] = (
                    "desc" if operation == "top_n" else "asc"
                )
            elif operation == "top_n" and aggregation == "max":
                operation = "maximum"
            elif operation == "bottom_n" and aggregation == "min":
                operation = "minimum"

        # Distinguish grouped maximum/minimum from group ranking.
        if group_by and top_match is None:
            if operation == "top_n" and aggregation == "max":
                operation = "maximum"

            elif operation == "bottom_n" and aggregation == "min":
                operation = "minimum"

        # Percentile parameters
        percentile_match = re.search(
            r"\b(\d{1,3}(?:\.\d+)?)\s*"
            r"(?:st|nd|rd|th)?\s*percentile\b",
            normalized,
        )

        if percentile_match:
            parameters["percentile"] = float(
                percentile_match.group(1)
            )

            if not 0 <= parameters["percentile"] <= 100:
                return self._clarify(
                    "Please specify a percentile between 0 and 100."
                )

        # Correlation method
        if operation == "correlation":

            if len(mentioned_columns) != 2:
                return self._clarify(
                    "Please specify exactly two columns whose "
                    "relationship you want to measure."
                )

            if "spearman" in normalized:
                parameters["method"] = "spearman"
            elif "kendall" in normalized:
                parameters["method"] = "kendall"
            else:
                parameters["method"] = "pearson"

        # Grouping intent
        if group_by:
            parameters["grouped"] = True

            if aggregation:
                parameters["aggregation"] = aggregation

            metric_columns = [
                column for column in mentioned_columns
                if column not in group_by
            ]

            if metric_columns:
                mentioned_columns = metric_columns

        if operation in {
            "mean",
            "median",
            "sum",
            "minimum",
            "maximum",
            "standard_deviation",
            "variance",
        }:
            if not mentioned_columns:
                return self._clarify(
                    "Please specify the numeric column to analyze."
                )

        if operation == "group_analysis" and not group_by:
            return self._clarify(
                "Please specify the column to group the data by."
            )

        # Filters
        filters = self._extract_filters(
            normalized,
            columns,
            group_by,
            mentioned_columns,
        )

        filtered_columns = {
            item["column"] for item in filters
        }

        if operation != "correlation":
            mentioned_columns = [
                column for column in mentioned_columns
                if column not in filtered_columns
                and column not in group_by
            ]

        # Resolve grouped operations
        if group_by and operation in {
            "mean",
            "median",
            "sum",
            "minimum",
            "maximum",
            "standard_deviation",
            "variance",
            "count",
            "top_n",
            "bottom_n",
            "unknown",
        }:
            operation = "group_analysis"

        if operation == "unknown" and not group_by:
            return self._clarify(
                "I couldn't identify the requested analysis. "
                "Please specify what you want to calculate."
            )

        # Overview
        if operation == "overview":
            confidence = max(confidence, 0.95)

        return AnalysisPlan(
            operation=operation,
            columns=mentioned_columns,
            group_by=group_by,
            filters=filters,
            parameters=parameters,
            confidence=confidence,
        )

    # ======================================================
    # LLM PLANNING
    # ======================================================

    def _plan_with_llm(
        self,
        question: str,
        profile: dict[str, Any],
        local_plan: AnalysisPlan,
    ) -> AnalysisPlan:
        """Use the shared LLM provider to interpret unclear questions."""

        if self.response_agent is None:
            return local_plan

        schema = {
            "columns": profile.get("columns", []),
            "row_count": profile.get("row_count"),
        }

        prompt = f"""
You are a planner for a CSV data analysis system.

Convert the user's question into a JSON analysis plan.
Use only the supplied dataset columns.
Never calculate results or invent data.

Dataset schema:
{schema}

User question:
{question}

Existing local interpretation:
{local_plan.to_dict()}

Return only valid JSON with these fields:
{{
    "operation": "overview | missing_values | duplicates | column_list | row_count | unique | correlation | group_analysis | mean | median | sum | minimum | maximum | standard_deviation | variance | count | percentage | distribution | top_n | bottom_n | percentile",
    "columns": [],
    "group_by": [],
    "filters": [],
    "parameters": {{}},
    "clarification": null,
    "confidence": 0.0
}}

Rules:
- Use exact column names from the schema.
- Use an empty list when columns or group_by are not required.
- For top_n and bottom_n, set parameters.limit.
- For grouped analysis, set group_by and parameters.aggregation when requested.
- Filters must use column, operator, and value.
- Allowed filter operators: ==, !=, >, >=, <, <=.
- If the question is ambiguous, set clarification to a concise question.
- Do not add explanations outside the JSON.
"""

        try:
            response = self.response_agent.generate_text(
                prompt,
                "Return a valid JSON analysis plan only.",
            )

            raw_text = response.get("text", "").strip()

            if raw_text.startswith("```"):
                raw_text = raw_text.split("\n", 1)[-1]
                raw_text = raw_text.rsplit("```", 1)[0].strip()

            data = json.loads(raw_text)

            if not isinstance(data, dict):
                return local_plan

            return AnalysisPlan(
                operation=data.get("operation", "unknown"),
                columns=data.get("columns", []),
                group_by=data.get("group_by", []),
                filters=data.get("filters", []),
                parameters=data.get("parameters", {}),
                clarification=data.get("clarification"),
                confidence=float(data.get("confidence", 0.0)),
            )

        except Exception:
            return local_plan

    # ======================================================
    # OPERATION DETECTION
    # ======================================================

    def _detect_operation(
        self,
        question: str,
    ) -> tuple[str, float]:

        priority = [
            "correlation",
            "missing_values",
            "duplicates",
            "percentile",
            "standard_deviation",
            "variance",
            "distribution",
            "percentage",
            "top_n",
            "bottom_n",
            "median",
            "mean",
            "sum",
            "minimum",
            "maximum",
            "unique",
            "count",
            "column_list",
            "row_count",
            "overview",
        ]

        matches = []

        for operation, pattern in self.OPERATION_PATTERNS.items():
            match = re.search(pattern, question)

            if match:
                matches.append(
                    (operation, match.start(), len(match.group()))
                )

        if not matches:
            return "unknown", 0.0

        matches.sort(
            key=lambda item: (
                priority.index(item[0])
                if item[0] in priority else 999,
                -item[2],
                item[1],
            )
        )

        operation = matches[0][0]

        confidence = (
            0.95 if matches[0][2] > 5
            else 0.85
        )

        return operation, confidence

    # ======================================================
    # COLUMN DETECTION
    # ======================================================

    def _find_mentioned_columns(
        self,
        question: str,
        columns: list[dict[str, Any]],
    ) -> list[str]:

        matches = []

        for column in columns:
            name = str(column.get("name", "")).strip()

            if not name:
                continue

            normalized_name = self._normalize(name)

            # Support common English plural forms.
            plural_forms = {normalized_name}

            if normalized_name.endswith(("s", "x", "z", "ch", "sh")):
                plural_forms.add(normalized_name + "es")
            elif normalized_name.endswith("y") and len(normalized_name) > 1:
                plural_forms.add(normalized_name[:-1] + "ies")
            else:
                plural_forms.add(normalized_name + "s")

            alternatives = sorted(
                plural_forms,
                key=len,
                reverse=True,
            )

            pattern = (
                r"(?<![a-z0-9])(?:"
                + "|".join(re.escape(form) for form in alternatives)
                + r")(?![a-z0-9])"
            )

            match = re.search(pattern, question)

            if match:
                matches.append((match.start(), name))

        matches.sort(key=lambda item: item[0])

        return list(dict.fromkeys(
            name for _, name in matches
        ))
    
    def _find_group_columns(
        self,
        question: str,
        columns: list[dict[str, Any]],
    ) -> list[str]:

        # Explicit ranking syntax, e.g. top 5 departments by salary.
        ranking = re.search(
            r"\b(?:top|bottom)\s+\d+\s+(.+?)\s+by\s+",
            question,
        )

        if ranking:
            group_phrase = ranking.group(1).strip()

            candidates = self._find_mentioned_columns(
                group_phrase,
                columns,
            )

            # Support simple plural forms such as "regions"
            # when the actual column is named "region".
            if not candidates:
                normalized_phrase = self._normalize(group_phrase)
                for column in columns:
                    name = str(column.get("name", "")).strip()

                    if not name:
                        continue

                    normalized_name = self._normalize(name)

                    plural_forms = {
                        normalized_name + "s",
                        normalized_name + "es",
                    }

                    if normalized_phrase in plural_forms:
                        candidates.append(name)

            # Do not fall through to "by" and mistake
            # the metric column for the grouping column.
            return candidates[:3]

        # Implicit grouping syntax:
        # "Which department has the highest average salary?"
        which_match = re.search(
            r"\bwhich\s+(.+?)\s+(?:has|have|shows|show|records|record)\b",
            question,
        )

        if which_match:
            group_phrase = which_match.group(1).strip()

            candidates = self._find_mentioned_columns(
                group_phrase,
                columns,
            )

            if candidates:
                return candidates[:3]

        # Suffix-style grouping, e.g. department-wise.
        wise_match = re.search(
            r"\b([a-z0-9_]+)[-\s]+wise\b",
            question,
        )

        if wise_match:
            candidates = self._find_mentioned_columns(
                wise_match.group(1),
                columns,
            )

            if candidates:
                return candidates[:3]

        # Implicit grouping syntax, e.g.:
        # Explicit grouping syntax.
        patterns = [
            r"\bgroup(?:ed)?\s+by\b",
            r"\bper\b",
            r"\bfor each\b",
            r"\bin each\b",
            r"\bby\b",
            r"\b([a-z0-9_]+)[-\s]+wise\b",
            r"\bacross\b",
            r"\bfor every\b",
            r"\bevery\b",
        ]

        for pattern in patterns:
            intent = re.search(pattern, question)

            if not intent:
                continue

            remaining = question[intent.end():]

            candidates = self._find_mentioned_columns(
                remaining,
                columns,
            )

            if candidates:
                return candidates[:3]

        for column in columns:
            name = str(column.get("name", "")).strip()

            if not name:
                continue

            normalized_name = self._normalize(name)

            pattern = (
                r"(?<![a-z0-9])"
                + re.escape(normalized_name)
                + r"(?![a-z0-9])\s+groups?\b"
            )

            if re.search(pattern, question):
                return [name]

        return []


    # ======================================================
    # AGGREGATION DETECTION
    # ======================================================

    def _detect_aggregation(
        self,
        question: str,
    ) -> str | None:

        patterns = [
            (r"\b(average|avg|mean)\b", "mean"),
            (r"\bmedian\b", "median"),
            (r"\b(sum|total)\b", "sum"),
            (r"\b(minimum|min|lowest|smallest)\b", "min"),
            (r"\b(maximum|max|highest|largest)\b", "max"),  
            (r"\bcount\b", "count"),
            (
                r"\b(standard deviation|std dev|stdev)\b",
                "std",
            ),
            (r"\bvariance\b", "var"),
        ]

        for pattern, aggregation in patterns:
            if re.search(pattern, question):
                return aggregation

        return None

    # ======================================================
    # BASIC FILTER EXTRACTION
    # ======================================================

    def _extract_filters(
        self,
        question: str,
        columns: list[dict[str, Any]],
        group_by: list[str],
        metric_columns: list[str],
    ) -> list[dict[str, Any]]:

        filters = []

        for column in columns:
            name = str(column.get("name", "")).strip()

            if not name:
                continue

            normalized_name = self._normalize(name)

            column_pattern = (
                r"(?<![a-z0-9])"
                + re.escape(normalized_name)
                + r"(?![a-z0-9])"
            )

            column_match = re.search(
                column_pattern,
                question,
            )

            if not column_match:
                continue

            tail = question[column_match.end():].strip()

            for pattern, operator in self.COMPARISON_OPERATORS:
                operator_match = re.match(
                    r"^\s*" + pattern,
                    tail,
                )

                if not operator_match:
                    continue

                value_match = re.match(
                    r"\s*(-?\d+(?:\.\d+)?)",
                    tail[operator_match.end():],
                )

                if value_match:
                    raw_value = value_match.group(1)

                    value = (
                        float(raw_value)
                        if "." in raw_value
                        else int(raw_value)
                    )

                    filters.append({
                        "column": name,
                        "operator": operator,
                        "value": value,
                    })

                    break

            if not any(
                item["column"] == name
                for item in filters
            ):
                equality = re.match(
                    r"\s*(?:is|equals|equal to)\s+"
                    r"([a-z0-9_.-]+)",
                    tail,
                )

                if equality:
                    filters.append({
                        "column": name,
                        "operator": "==",
                        "value": equality.group(1),
                    })

        return filters

    # ======================================================
    # UTILITIES
    # ======================================================

    @staticmethod
    def _normalize(value: str) -> str:
        value = value.lower().strip()
        value = re.sub(r"[_\-]+", " ", value)
        value = re.sub(r"\s+", " ", value)
        return value

    @staticmethod
    def _clarify(message: str) -> AnalysisPlan:
        return AnalysisPlan(
            operation="clarification",
            clarification=message,
            confidence=1.0,
        )
