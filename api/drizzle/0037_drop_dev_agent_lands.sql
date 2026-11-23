-- `dev-agent` BR-03: the dev agent never lands now; what Selo Ops kept to send it land events goes.
DELETE FROM "app_settings" WHERE "key" IN ('devAgentLandsSent', 'devAgentLandsRequested', 'devAgentTrainHolds');
