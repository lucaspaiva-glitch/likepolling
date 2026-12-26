use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GateVerdict {
    WorkingDraft,
    Go,
    Optimize,
    Redesign,
}

impl GateVerdict {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::WorkingDraft => "",
            Self::Go => "GO",
            Self::Optimize => "OPTIMIZE",
            Self::Redesign => "REDESIGN",
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct ConceptEvidence {
    pub observation: String,
    pub first_why: String,
    pub root_why: String,
    pub benefit: String,
    pub proof: String,
    pub end_line: String,
    pub purchase_intent: Option<f64>,
    pub relevance: Option<f64>,
    pub expensiveness: Option<f64>,
    pub differentiation: Option<f64>,
    pub incremental: Option<bool>,
    pub relevant: Option<bool>,
    pub different: Option<bool>,
    pub acceptors: String,
    pub rejecters: String,
}

impl ConceptEvidence {
    pub fn verdict(&self) -> GateVerdict {
        if self == &Self::default() {
            return GateVerdict::WorkingDraft;
        }
        let outcomes = [self.incremental, self.relevant, self.different];
        let intent = self.purchase_intent.filter(|n| n.is_finite() && *n >= 0.0);
        if intent.is_some_and(|n| n <= 100.0) || outcomes.contains(&Some(false)) {
            return GateVerdict::Redesign;
        }
        let concept = [
            &self.observation,
            &self.first_why,
            &self.root_why,
            &self.benefit,
            &self.proof,
            &self.end_line,
        ];
        let scores = [self.relevance, self.expensiveness, self.differentiation];
        if intent.is_some()
            && outcomes == [Some(true); 3]
            && concept.iter().all(|value| !value.trim().is_empty())
            && scores
                .iter()
                .all(|score| score.is_some_and(|n| n.is_finite() && n >= 0.0))
        {
            return GateVerdict::Go;
        }
        GateVerdict::Optimize
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub enum Benchmark {
    High,
    Low,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct LaunchEvidence {
    pub trial: Option<Benchmark>,
    pub repeat: Option<Benchmark>,
    pub forecast_percent: Option<f64>,
    pub within_category_percent: Option<f64>,
    pub outside_category_percent: Option<f64>,
    pub price_change_percent: Option<f64>,
    pub price_elasticity: Option<f64>,
    pub baseline_volume: Option<f64>,
    pub cannibalization_percent: Option<f64>,
}

impl LaunchEvidence {
    pub fn verdict(&self) -> GateVerdict {
        use Benchmark::{High, Low};
        if self == &Self::default() {
            return GateVerdict::WorkingDraft;
        }
        match (self.trial, self.repeat) {
            (Some(Low), Some(Low)) => GateVerdict::Redesign,
            (Some(High), Some(High))
                if self
                    .forecast_percent
                    .is_some_and(|n| n.is_finite() && n >= 80.0)
                    && self.valid_volume_split() =>
            {
                GateVerdict::Go
            }
            _ => GateVerdict::Optimize,
        }
    }

    fn valid_volume_split(&self) -> bool {
        self.within_category_percent
            .zip(self.outside_category_percent)
            .is_some_and(|(within, outside)| {
                (0.0..=100.0).contains(&within)
                    && (0.0..=100.0).contains(&outside)
                    && (within + outside - 100.0).abs() < 0.001
            })
    }

    pub fn estimated_volume(&self) -> Option<f64> {
        let (baseline, change, elasticity) = (
            self.baseline_volume?,
            self.price_change_percent?,
            self.price_elasticity?,
        );
        if baseline < 0.0 || change < -100.0 {
            return None;
        }
        let estimate = baseline * (1.0 + change / 100.0 * elasticity);
        (estimate.is_finite() && estimate >= 0.0).then_some(estimate)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concept_does_not_pass_with_missing_evidence() {
        let mut evidence = ConceptEvidence::default();
        assert_eq!(evidence.verdict(), GateVerdict::WorkingDraft);
        evidence.purchase_intent = Some(100.0);
        assert_eq!(evidence.verdict(), GateVerdict::Redesign);
        evidence.purchase_intent = Some(101.0);
        assert_eq!(evidence.verdict(), GateVerdict::Optimize);
        for item in [
            &mut evidence.observation,
            &mut evidence.first_why,
            &mut evidence.root_why,
            &mut evidence.benefit,
            &mut evidence.proof,
            &mut evidence.end_line,
        ] {
            *item = "Supplied".into();
        }
        evidence.relevance = Some(1.0);
        evidence.expensiveness = Some(2.0);
        evidence.differentiation = Some(3.0);
        evidence.incremental = Some(true);
        evidence.relevant = Some(true);
        evidence.different = Some(true);
        assert_eq!(evidence.verdict(), GateVerdict::Go);
    }

    #[test]
    fn launch_needs_forecast_and_valid_sales_split() {
        let mut evidence = LaunchEvidence::default();
        assert_eq!(evidence.verdict(), GateVerdict::WorkingDraft);
        evidence.trial = Some(Benchmark::High);
        evidence.repeat = Some(Benchmark::High);
        evidence.forecast_percent = Some(80.0);
        evidence.within_category_percent = Some(25.0);
        evidence.outside_category_percent = Some(70.0);
        assert_eq!(evidence.verdict(), GateVerdict::Optimize);
        evidence.outside_category_percent = Some(75.0);
        assert_eq!(evidence.verdict(), GateVerdict::Go);
        evidence.baseline_volume = Some(100.0);
        evidence.price_change_percent = Some(10.0);
        evidence.price_elasticity = Some(-1.0);
        assert_eq!(evidence.estimated_volume(), Some(90.0));
        evidence.price_change_percent = Some(f64::NAN);
        assert_eq!(evidence.estimated_volume(), None);
    }
}
