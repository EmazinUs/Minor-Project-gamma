const { TrainingDataPreparer } = require("./scripts/prepareTrainingData");

const preparer = new TrainingDataPreparer();
preparer.prepareDisasterClassificationData().then((data) => {
  console.log(data);
});
