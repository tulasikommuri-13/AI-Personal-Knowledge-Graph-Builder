vector_store=None
graph_store=None
nlp_service=None

def configure(*,vectors=None,graph=None,nlp=None):
    global vector_store,graph_store,nlp_service
    vector_store,graph_store,nlp_service=vectors,graph,nlp

def register_graph_store(store):
    """Register the lifecycle-managed GraphStore without resetting M4 adapters."""
    global graph_store
    graph_store = store

def register_vector_store(store):
    """Register the VectorStore without resetting other integrations."""
    global vector_store
    vector_store = store
