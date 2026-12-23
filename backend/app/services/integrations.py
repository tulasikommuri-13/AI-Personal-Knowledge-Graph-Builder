vector_store=None
graph_store=None
nlp_service=None
def configure(*,vectors=None,graph=None,nlp=None):
    global vector_store,graph_store,nlp_service
    vector_store,graph_store,nlp_service=vectors,graph,nlp
