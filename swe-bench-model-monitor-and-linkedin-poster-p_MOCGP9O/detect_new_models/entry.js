export default defineComponent({
  name: "Detect New SWE-bench Models",
  description: "Store current model data and compare with previous data to detect new models added to the SWE-bench leaderboard",
  type: "action",
  props: {
    data_store: {
      type: "data_store"
    },
    currentModelData: {
      type: "object",
      label: "Current Model Data", 
      description: "The scraped model data from the current run (can be an array of models or object containing models)"
    }
  },
  async run({ $ }) {
    // Get previous model data from data store
    const previousModelData = await this.data_store.get("swe_bench_models") || [];
    
    // Extract current models - handle various possible data structures
    let currentModels = [];
    if (Array.isArray(this.currentModelData)) {
      currentModels = this.currentModelData;
    } else if (this.currentModelData?.models && Array.isArray(this.currentModelData.models)) {
      currentModels = this.currentModelData.models;
    } else if (this.currentModelData?.data && Array.isArray(this.currentModelData.data)) {
      currentModels = this.currentModelData.data;
    } else if (typeof this.currentModelData === 'object') {
      // Try to extract models from object values
      currentModels = Object.values(this.currentModelData).filter(item => 
        typeof item === 'object' && item !== null
      );
    }
    
    // Create a set of previous model identifiers for quick lookup
    const previousModelIds = new Set(
      previousModelData.map(model => {
        // Try different possible identifier fields
        return model.name || 
               model.model_name || 
               model.id || 
               model.title ||
               model.model ||
               JSON.stringify(model);
      })
    );
    
    // Find new models by comparing with previous data
    const newModels = currentModels.filter(currentModel => {
      const modelId = currentModel.name || 
                      currentModel.model_name || 
                      currentModel.id || 
                      currentModel.title ||
                      currentModel.model ||
                      JSON.stringify(currentModel);
      return !previousModelIds.has(modelId);
    });
    
    // Store current model data for next comparison
    await this.data_store.set("swe_bench_models", currentModels);
    await this.data_store.set("last_check_timestamp", new Date().toISOString());
    
    // Export summary
    $.export("$summary", `Found ${newModels.length} new model${newModels.length !== 1 ? 's' : ''} on SWE-bench leaderboard`);
    
    return {
      newModels,
      newModelCount: newModels.length,
      totalCurrentModels: currentModels.length,
      totalPreviousModels: previousModelData.length,
      comparisonTimestamp: new Date().toISOString(),
      isFirstRun: previousModelData.length === 0
    };
  }
});