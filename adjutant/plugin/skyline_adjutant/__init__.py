"""Skyline console feature set for Adjutant: a logged-in user asks for a new project, an admin approves it.

Adjutant's own sign-up (`/v1/openstack/sign-up`, task `create_project_and_user`) is anonymous and finishes with an
emailed token. The console only lets Keystone users who are already logged in ask for a project, so this feature set
binds Adjutant's `NewProjectAction` ("creates a new project for the current keystone_user") to an authenticated API:

    POST /v1/actions/RequestProject   {"project_name": "...", "description": "..."}   -> 202, task request_project
    GET  /v1/actions/RequestProject                                                   -> the caller's last requests

The requester comes from the Keystone token, never from the body. On approval (`POST /v1/tasks/<uuid>`,
{"approved": true}, admin only) the project is created in the requester's domain and the requester gets the roles in
`workflow.action_defaults.NewProjectAction.default_roles`; no token step follows.
"""

from django.utils import timezone
from rest_framework.response import Response

from adjutant.api import utils
from adjutant.api.v1.base import BaseDelegateAPI
from adjutant.feature_set import BaseFeatureSet
from adjutant.tasks.models import Task
from adjutant.tasks.v1.base import BaseTask

TASK_TYPE = "request_project"
HISTORY_SIZE = 10


class RequestProjectTask(BaseTask):
    task_type = TASK_TYPE
    default_actions = ["NewProjectAction"]
    # a second identical request (same name, same user) is refused while the first one is open
    duplicate_policy = "block"
    # every request waits for an admin, whatever the deployment config says
    allow_auto_approve = False
    email_config = {"initial": None, "token": None, "completed": None}


class RequestProject(BaseDelegateAPI):
    url = r"^actions/RequestProject/?$"

    task_type = TASK_TYPE

    @utils.authenticated
    def get(self, request):
        """The caller's last requests, newest first."""
        user_id = request.keystone_user["user_id"]
        tasks = Task.objects.filter(task_type__exact=self.task_type).order_by("-created_on")[:200]
        result = []
        for task in tasks:
            if (task.keystone_user or {}).get("user_id") != user_id:
                continue
            data = {}
            for action in task.actions:
                data.update(action.action_data)
            if task.cancelled:
                status = "Cancelled"
            elif task.completed:
                status = "Completed"
            else:
                status = "Awaiting Approval"
            result.append(
                {
                    "id": task.uuid,
                    "project_name": data.get("project_name"),
                    "description": data.get("description"),
                    "status": status,
                    "task_created": task.created_on,
                    "completed_on": task.completed_on,
                    "notes": task.task_notes,
                }
            )
            if len(result) >= HISTORY_SIZE:
                break
        return Response({"requests": result})

    @utils.authenticated
    def post(self, request, format=None):
        self.logger.info("(%s) - New RequestProject request." % timezone.now())
        keystone_user = request.keystone_user
        data = request.data
        # only these fields are taken from the body; the rest comes from the token
        action_data = {
            "project_name": data.get("project_name"),
            "description": data.get("description") or "",
            "domain_id": keystone_user["project_domain_id"],
            "parent_id": None,
        }
        task_data = {"keystone_user": keystone_user, "project_id": keystone_user.get("project_id")}
        self.task_manager.create_from_data(self.task_type, task_data, action_data)
        return Response({"notes": ["task created"]}, status=202)


class SkylineFeatureSet(BaseFeatureSet):
    tasks = [RequestProjectTask]
    delegate_apis = [RequestProject]
