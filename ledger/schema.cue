package ledger

import "strings"

#ID:     =~"^(GOAL|SPEC|REQ|TASK|DEC)-[0-9a-hjkmnp-tv-z]{4}$"
#GoalID: #ID & =~"^GOAL-"
#SpecID: #ID & =~"^SPEC-"
#ReqID:  #ID & =~"^REQ-"
#DecID:  #ID & =~"^DEC-"

#Goal: {
	kind:         "Goal"
	id:           #GoalID
	title:        string
	status:       "planned" | "active" | "done" | "dropped"
	metric:       string
	budget:       string
	due?:         string
	after:        [...#GoalID] | *[]
	entry?:       string
	deferred_by?: #DecID
	if status == "planned" {after: [_, ...], entry: string}
}
#Spec: {kind: "Spec", id: #SpecID, title: string, reqs: [...#ReqID]}
#Req: {
	kind:      "Req"
	id:        #ReqID
	goal:      #GoalID
	statement: string
	verify:    "test" | "rule" | "manual"
	category?: "function" | "interface" | "quality" | "constraint"
}
#Task: {kind: "Task", id: #ID & =~"^TASK-", spec: #SpecID, issue?: int, pending: [...#ReqID] | *[]}
#Decision: {
	kind:          "Decision"
	id:            #DecID
	title:         string
	status:        "agreed" | "provisional" | "superseded"
	reversibility: "easy" | "costly" | "irreversible"
	why:           string & strings.MaxRunes(300)
	revisit_if?:   string
	depends_on:    [...#ID] | *[]
}
#Node: #Goal | #Spec | #Req | #Task | #Decision

nodes: [string]~(ID,_): #Node & {id: ID}

jsonld: {
	"@context": {
		"@vocab": "urn:harness:"
		kind:     "@type"
		goal: {"@type": "@vocab"}, spec: {"@type": "@vocab"}, reqs: {"@type": "@vocab"}
		pending: {"@type": "@vocab"}, depends_on: {"@type": "@vocab"}
		after: {"@type": "@vocab"}, deferred_by: {"@type": "@vocab"}
	}
	"@graph": [for k, n in nodes {{for f, v in n {(f): v}}, "@id": "urn:harness:\(k)"}]
}
